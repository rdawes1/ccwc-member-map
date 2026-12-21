// Airtable → static site data.
// Reads the CCWC "Members" table (only rows with "Publish on Map" checked), keeps public
// fields only, works out each member's counties, caches logos locally (Airtable attachment
// links expire after a few hours), and writes public/data/members.json.
//
//   AIRTABLE_TOKEN=pat… AIRTABLE_BASE_ID=app… node scripts/sync.mjs
//   node scripts/sync.mjs --preview   # local testing only: ALL rows → members.preview.json (never deployed)
//
// The token only needs data.records:read on the base. Internal fields are never requested.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const sharp = await import('sharp').then(m => m.default).catch(() => null); // optional: shrinks logos

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const PREVIEW = process.argv.includes('--preview');

// Local runs can keep credentials in a gitignored .env file.
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) for (const l of fs.readFileSync(envFile, 'utf8').split('\n')) {
  const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const TOKEN = process.env.AIRTABLE_TOKEN, BASE = process.env.AIRTABLE_BASE_ID, TABLE = process.env.AIRTABLE_TABLE || 'Members';
if (!TOKEN || !BASE) { console.error('Set AIRTABLE_TOKEN and AIRTABLE_BASE_ID.'); process.exit(1); }

const FIELDS = ['Organization Name', 'Publish on Map', 'Short Description', 'Organization Type', 'Year Founded', 'Year Joined Coalition',
  'Members / Supporters', 'Staff Size', 'City', 'State', 'Latitude', 'Longitude', 'Service Area Type', 'States Served', 'Counties Served',
  'Service Area Notes', 'Issue Areas', 'Logo', 'Website', 'Public Email', 'Facebook', 'Instagram', 'LinkedIn', 'Bluesky', 'Member Highlight URL'];
const WATERSHED_STATES = ['DC', 'DE', 'MD', 'NY', 'PA', 'VA', 'WV'];

async function fetchRecords() {
  const out = []; let offset;
  do {
    const p = new URLSearchParams({ pageSize: '100' });
    FIELDS.forEach(f => p.append('fields[]', f));
    if (!PREVIEW) p.set('filterByFormula', '{Publish on Map}');
    if (offset) p.set('offset', offset);
    const r = await fetch(`https://api.airtable.com/v0/${BASE}/${encodeURIComponent(TABLE)}?${p}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    const j = await r.json();
    if (!r.ok) throw new Error(`Airtable ${r.status}: ${JSON.stringify(j.error || j)}`);
    out.push(...j.records); offset = j.offset;
  } while (offset);
  return out;
}

// County pick-list label ("Kent County (MD)", "Richmond city (VA)") → FIPS
const counties = JSON.parse(fs.readFileSync(path.join(PUB, 'data/counties.geojson'), 'utf8')).features.map(f => f.properties);
const label = c => c.st === 'DC' ? 'District of Columbia (DC)' : /city$/i.test(c.name) ? `${c.name} (${c.st})` : `${c.name} County (${c.st})`;
const FIPS = Object.fromEntries(counties.map(c => [label(c), c.fips]));
const ALL = counties.map(c => c.fips);

const slug = s => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const url = v => (typeof v === 'string' && /^https?:\/\//i.test(v.trim()) ? v.trim() : typeof v === 'string' && v.trim() ? 'https://' + v.trim() : null);

// ---------- logos ----------
const LOGO_DIR = path.join(PUB, PREVIEW ? 'preview-logos' : 'logos');
const LOGO_WEB = PREVIEW ? 'preview-logos' : 'logos';
fs.mkdirSync(LOGO_DIR, { recursive: true });
const manifestPath = path.join(LOGO_DIR, 'manifest.json');
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/svg+xml': 'svg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' };

async function cacheLogo(id, att) {
  if (!att) return null;
  const prev = manifest[id];
  if (prev && prev.att === att.id && fs.existsSync(path.join(LOGO_DIR, prev.file))) return `${LOGO_WEB}/${prev.file}`;
  // Prefer Airtable's large thumbnail (PNG, ≤ 512px) for raster images; keep SVGs as-is.
  const src = att.type === 'image/svg+xml' ? att.url : (att.thumbnails?.large?.url || att.url);
  try {
    const r = await fetch(src, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const type = (r.headers.get('content-type') || att.type || '').split(';')[0];
    let buf = Buffer.from(await r.arrayBuffer());
    let ext = EXT[type] || (att.filename?.split('.').pop() || 'png').toLowerCase();
    if (sharp && ext !== 'svg') {
      try { buf = await sharp(buf).resize(400, 400, { fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer(); ext = 'png'; }
      catch (e) { console.warn(`  could not resize logo for ${id}: ${e.message}`); }
    }
    const file = `${id}.${ext}`;
    fs.writeFileSync(path.join(LOGO_DIR, file), buf);
    if (prev && prev.file !== file) fs.rmSync(path.join(LOGO_DIR, prev.file), { force: true });
    manifest[id] = { att: att.id, file };
    return `${LOGO_WEB}/${file}`;
  } catch (e) { console.warn(`  logo failed for ${id}: ${e.message}`); return prev ? `${LOGO_WEB}/${prev.file}` : null; }
}

// ---------- build ----------
const records = await fetchRecords();
const used = new Set();
const members = [];
for (const r of records.sort((a, b) => (a.fields['Organization Name'] || '').localeCompare(b.fields['Organization Name'] || ''))) {
  const f = r.fields;
  if (!f['Organization Name']) continue;
  let id = slug(f['Organization Name']) || r.id.toLowerCase();
  for (let i = 2; used.has(id); i++) id = `${slug(f['Organization Name'])}-${i}`;
  used.add(id);

  const areaType = f['Service Area Type'] || null;
  const statesServed = (f['States Served'] || []).filter(s => WATERSHED_STATES.includes(s));
  const st = WATERSHED_STATES.includes(f.State) ? f.State : null;
  let list = [], wide = false;
  if (areaType === 'Watershed-wide' || areaType === 'National') { list = ALL; wide = true; }
  else if (areaType === 'Statewide') { const ss = statesServed.length ? statesServed : st ? [st] : []; list = counties.filter(c => ss.includes(c.st)).map(c => c.fips); }
  else if (areaType === 'Specific counties') list = (f['Counties Served'] || []).map(l => FIPS[l]).filter(Boolean);

  members.push({
    id, name: f['Organization Name'].trim(),
    city: f.City || '', st: st || '',
    lat: num(f.Latitude), lng: num(f.Longitude),
    scope: f['Organization Type'] || '',
    issues: f['Issue Areas'] || [],
    desc: (f['Short Description'] || '').trim(),
    logo: await cacheLogo(id, (f.Logo || [])[0]),
    web: url(f.Website), email: f['Public Email'] || null,
    facebook: url(f.Facebook), instagram: url(f.Instagram), linkedin: url(f.LinkedIn), bluesky: url(f.Bluesky),
    highlight: url(f['Member Highlight URL']),
    supporters: num(f['Members / Supporters']), staff: num(f['Staff Size']),
    founded: num(f['Year Founded']), joined: num(f['Year Joined Coalition']),
    areaType, states: areaType === 'Statewide' ? (statesServed.length ? statesServed : st ? [st] : []) : statesServed,
    counties: wide ? [] : list, wide, areaNotes: (f['Service Area Notes'] || '').trim() || null,
  });
}

// Remove logos of members no longer published.
if (!PREVIEW) for (const [id, m] of Object.entries(manifest)) if (!used.has(id)) { fs.rmSync(path.join(LOGO_DIR, m.file), { force: true }); delete manifest[id]; }
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');

const outFile = path.join(PUB, 'data', PREVIEW ? 'members.preview.json' : 'members.json');
const prevOut = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : null;
const body = { count: members.length, members };
// Only bump generatedAt when the data actually changed, so unchanged nightly runs make no commit.
const same = prevOut && JSON.stringify({ count: prevOut.count, members: prevOut.members }) === JSON.stringify(body);
fs.writeFileSync(outFile, JSON.stringify({ generatedAt: same ? prevOut.generatedAt : new Date().toISOString(), ...body }) + '\n');
console.log(`${PREVIEW ? 'Preview' : 'Published'} members: ${members.length} → ${path.relative(ROOT, outFile)}${same ? ' (unchanged)' : ''}`);
console.log(`  with logo ${members.filter(m => m.logo).length}, on map ${members.filter(m => m.lat != null).length}, with service area ${members.filter(m => m.wide || m.counties.length).length}`);
