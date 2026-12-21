/* Choose Clean Water Coalition — Member Map
   Reads data/members.json (published Airtable rows) and the boundary layers in data/. */

const P = new URLSearchParams(location.search);
const list = v => (v ? v.split(',').filter(Boolean) : []);
if (P.get('embed')) document.documentElement.classList.add('embed');
if (P.get('maponly')) document.documentElement.classList.add('maponly');

const S = {
  view: P.get('view') || 'hq',
  states: new Set(list(P.get('state'))),
  issues: new Set(list(P.get('issue'))),
  scopes: new Set(list(P.get('scope'))),
  boundary: P.get('boundary') || 'watershed',
  q: P.get('q') || '',
  member: P.get('member'),
  wide: P.get('wide') === '1',
  allIssues: P.get('allissues') === '1',
};

const LOGO_COLORS = ['#00375C', '#0094CF', '#187C3D', '#0B4A73', '#2F7FA6', '#1E5E46', '#7A5A12'];
const RAMP = ['#DCEFF8', '#A9D7EE', '#6CB9E0', '#2E97CC', '#0B6FA5', '#00375C'];
const ISSUE_ICON = Object.fromEntries(ISSUES.map(i => [i.key, i.icon]));
const STATE_NAME = Object.fromEntries(STATES.map(s => [s.st, s.name]));

let map, MEMBERS = [], BY_ID = {}, COUNTY = {}, COUNTY_FC, HUC8_FC, STATES_FC, WS_FC, CONGRESS_FC, labelFont, DATA = {};
const UNIT_LABEL = { county: 'county', none: 'county', watershed: 'subwatershed', state: 'state', congress: 'congressional district' };
const $ = s => document.querySelector(s);
const icons = () => lucide.createIcons({ attrs: { 'stroke-width': 1.9 } });

/* ---------------- helpers ---------------- */
function initials(name) {
  const w = name.replace(/[^A-Za-z ]/g, ' ').split(/\s+/).filter(x => x && !/^(of|the|for|and|de|la)$/i.test(x));
  return (w[0]?.[0] || '') + (w[1]?.[0] || '');
}
function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function monogram(m, cls) {
  return `<div class="logo ${cls}" style="background:${LOGO_COLORS[hash(m.name) % LOGO_COLORS.length]}">${esc(initials(m.name).toUpperCase())}</div>`;
}
function logo(m, cls = '') {
  if (m.logo) return `<div class="logo img ${cls}"><img src="${esc(m.logo)}" alt="${esc(m.name)} logo" loading="lazy" onerror="this.parentNode.outerHTML=window.__mono('${esc(m.id)}','${cls}')"></div>`;
  return monogram(m, cls);
}
window.__mono = (id, cls) => monogram(BY_ID[id], cls);
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'Website'; } };
const place = (m, long) => [m.city, long ? (STATE_NAME[m.st] || m.st) : m.st].filter(Boolean).join(', ');
const located = m => Number.isFinite(m.lat) && Number.isFinite(m.lng);
const fmt = n => n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1).replace('.0', '') + 'k' : String(n);
const joinWords = a => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];

function matches(m, skip = '') {
  if (S.q) {
    const q = S.q.toLowerCase();
    const hit = m.name.toLowerCase().includes(q) || (m.city || '').toLowerCase().includes(q) ||
      (!m.wide && m.counties.some(f => COUNTY[f]?.name.toLowerCase().includes(q)));
    if (!hit) return false;
  }
  if (skip !== 'states' && S.states.size && !m.wide && !S.states.has(m.st) && !m.counties.some(f => S.states.has(COUNTY[f]?.st))) return false;
  if (skip !== 'issues' && S.issues.size && !m.issues.some(i => S.issues.has(i))) return false;
  if (skip !== 'scopes' && S.scopes.size && !S.scopes.has(m.scope)) return false;
  return true;
}
const filtered = () => MEMBERS.filter(m => matches(m));

function syncUrl() {
  const p = new URLSearchParams();
  if (P.get('embed')) p.set('embed', '1');
  if (P.get('preview')) p.set('preview', P.get('preview'));
  if (S.view !== 'hq') p.set('view', S.view);
  if (S.states.size) p.set('state', [...S.states].join(','));
  if (S.issues.size) p.set('issue', [...S.issues].join(','));
  if (S.scopes.size) p.set('scope', [...S.scopes].join(','));
  if (S.boundary !== 'watershed') p.set('boundary', S.boundary);
  if (S.member) p.set('member', S.member);
  if (S.wide) p.set('wide', '1');
  history.replaceState(null, '', '?' + p.toString());
}

/* ---------------- panel ---------------- */
function renderFilters() {
  const countFor = (key, fn) => MEMBERS.filter(m => matches(m, key) && fn(m)).length;

  $('#f-states').innerHTML = STATES.map(s =>
    `<button class="chip state ${S.states.has(s.st) ? 'on' : ''}" data-st="${s.st}" title="${s.name}">${s.st}</button>`).join('');

  const shown = S.allIssues ? ISSUES : ISSUES.filter((i, k) => k < 6 || S.issues.has(i.key));
  $('#f-issues').innerHTML = shown.map(i =>
    `<button class="chip ${S.issues.has(i.key) ? 'on' : ''}" data-issue="${i.key}"><i data-lucide="${i.icon}"></i>${i.key}<span class="n">${countFor('issues', m => m.issues.includes(i.key))}</span></button>`).join('');
  $('#more-issues').textContent = S.allIssues ? 'Show fewer' : 'Show all 12';

  $('#f-scopes').innerHTML = SCOPES.map(s =>
    `<button class="chip ${S.scopes.has(s) ? 'on' : ''}" data-scope="${s}">${s}<span class="n">${countFor('scopes', m => m.scope === s)}</span></button>`).join('');

  document.querySelectorAll('.mode button').forEach(b => b.classList.toggle('active', b.dataset.view === S.view));
  document.querySelectorAll('#f-boundary button').forEach(b => b.classList.toggle('active', b.dataset.b === S.boundary));
}

function sortMembers(arr) {
  return [...arr].sort((a, b) =>
    ((S.states.size ? (S.states.has(b.st) - S.states.has(a.st)) : 0)) ||
    (!!b.logo - !!a.logo) ||
    a.name.localeCompare(b.name));
}

const PAGE = 60;
let shownCount = PAGE;
function renderResults() {
  const res = sortMembers(filtered());
  const any = S.states.size || S.issues.size || S.scopes.size || S.q;
  $('#count').textContent = res.length;
  $('#count-label').textContent = any ? `of ${MEMBERS.length} members match` : 'member organizations';
  $('#clear').hidden = !any;
  if (!MEMBERS.length) {
    $('#results').innerHTML = `<li class="empty"><i data-lucide="map-pin-off"></i><b>No members are published yet</b><span>Members appear here once “Publish on Map” is checked in Airtable and the nightly update runs.</span></li>`;
    icons(); return;
  }
  if (!res.length) {
    $('#results').innerHTML = `<li class="empty"><i data-lucide="search-x"></i><b>No members match these filters</b><span>Try removing a filter or searching for a different name.</span></li>`;
    icons(); return;
  }
  $('#results').innerHTML = res.slice(0, shownCount).map(m => `
    <li class="card" data-id="${esc(m.id)}">
      ${logo(m)}
      <div>
        <h4>${esc(m.name)}</h4>
        <div class="meta">${esc(place(m))}${place(m) ? '<span class="dot"></span>' : ''}${esc(m.scope || '')}</div>
        <div class="icons">${m.issues.slice(0, 5).map(i => `<i data-lucide="${ISSUE_ICON[i]}" title="${esc(i)}"></i>`).join('')}</div>
      </div>
      <i data-lucide="chevron-right" class="go"></i>
    </li>`).join('') + (res.length > shownCount ? `<li class="more"><button class="btn btn-ghost btn-block" id="show-more">Show ${Math.min(PAGE, res.length - shownCount)} more</button></li>` : '');
  const more = $('#show-more'); if (more) more.onclick = e => { e.stopPropagation(); shownCount += PAGE; renderResults(); };
  icons();
}

function renderStory() {
  $('#story').hidden = !!S.member;
  const res = filtered();
  const parts = [];
  if (S.scopes.size) parts.push(`<em>${joinWords([...S.scopes].map(s => s.toLowerCase()))}</em> members`);
  else parts.push('members');
  const where = S.states.size ? ` working in <em>${joinWords([...S.states].map(s => STATE_NAME[s]))}</em>` : '';
  const on = S.issues.size ? ` on <em>${joinWords([...S.issues])}</em>` : '';
  let sub;
  if (S.view === 'coverage') {
    const unit = UNIT_LABEL[S.boundary];
    sub = `Shaded by how many members work in each ${unit}`;
  } else {
    sub = (S.states.size || S.issues.size || S.scopes.size) ? 'Dots show each member’s headquarters' : 'Headquartered across six states and the District of Columbia';
  }
  const lead = (S.states.size || S.issues.size || S.scopes.size)
    ? `${parts[0]}${where}${on}`
    : 'member organizations working for clean water';
  $('#story').innerHTML = `<div class="story-pill"><span class="num">${res.length}</span><div>${lead}<span class="sub">${sub}</span></div></div>`;
}

function renderLegend() {
  const el = $('#legend');
  if (S.view === 'coverage') {
    const unit = UNIT_LABEL[S.boundary];
    const max = window._covMax || 1;
    el.innerHTML = `
      <h4>Members working in each ${unit}</h4>
      <div class="ramp">${RAMP.map(c => `<span style="background:${c}"></span>`).join('')}</div>
      <div class="ticks"><span>1</span><span>${Math.round(max / 2)}</span><span>${max}+</span></div>
      <label class="toggle ${S.wide ? 'on' : ''}" id="wide-toggle"><i></i>Include statewide, regional &amp; national groups</label>
      <div class="note">${S.wide ? 'Showing every member that works in an area.' : `Showing locally focused members. ${MEMBERS.filter(m => (m.wide || m.scope === 'State') && matches(m)).length} statewide, regional &amp; national members are hidden so local patterns stand out.`}</div>`;
    $('#wide-toggle').onclick = () => { S.wide = !S.wide; update(); };
  } else {
    el.innerHTML = `
      <h4>Map key</h4>
      <div class="row"><span class="sw" style="background:#0094CF;box-shadow:0 0 0 2px #fff,0 0 0 3px #0094CF33"></span>Member headquarters</div>
      <div class="row"><span class="sw" style="width:20px;height:20px;background:#00375C;color:#fff;font-size:10px;font-weight:800;display:grid;place-items:center">12</span>Several members nearby — click to zoom</div>
      ${S.member ? '<div class="row"><span class="sw" style="border-radius:4px;background:#187C3D66;border:1.5px solid #187C3D"></span>Selected member’s service area</div>' : ''}`;
  }
}

function renderProfile() {
  const m = BY_ID[S.member];
  $('#explore').hidden = !!m;
  $('#profile').hidden = !m;
  if (!m) { $('#print-sheet').innerHTML = ''; return; }
  const cs = m.counties.map(f => COUNTY[f]).filter(Boolean);
  const stName = STATE_NAME[m.st] || m.st || '';
  const statesServed = (m.states || []).map(s => STATE_NAME[s] || s);
  let areaTitle, areaSub;
  if (m.areaType === 'National') { areaTitle = 'National'; areaSub = 'Works nationally, including across the Chesapeake Bay watershed.'; }
  else if (m.wide) { areaTitle = 'Entire Chesapeake Bay watershed'; areaSub = 'Works across all six watershed states and the District of Columbia.'; }
  else if (m.areaType === 'Statewide') { areaTitle = `Statewide · ${joinWords(statesServed) || stName}`; areaSub = `${cs.length} watershed counties and independent cities.`; }
  else if (cs.length) { areaTitle = `${cs.length} ${cs.length === 1 ? 'county' : 'counties'}`; areaSub = joinWords(cs.map(c => `${c.name}${/city$/i.test(c.name) || c.st === 'DC' ? '' : ' Co.'}, ${c.st}`)); }
  else { areaTitle = 'Service area not listed yet'; areaSub = ''; }
  if (m.areaNotes) areaSub = (areaSub ? areaSub + ' ' : '') + m.areaNotes;
  const desc = m.desc || `${m.name} is a ${m.scope ? m.scope.toLowerCase() + ' ' : ''}member of the Choose Clean Water Coalition${place(m) ? `, based in ${place(m)}` : ''}.`;
  const stats = [
    m.supporters ? `<div><b>${fmt(m.supporters)}</b><span>Members</span></div>` : '',
    m.staff ? `<div><b>${m.staff}</b><span>Staff</span></div>` : '',
    m.joined ? `<div><b>${m.joined}</b><span>In coalition since</span></div>` : (m.founded ? `<div><b>${m.founded}</b><span>Founded</span></div>` : ''),
  ].filter(Boolean);
  const link = (href, icon, label) => href ? `<a class="icon-btn" href="${esc(href)}" target="_blank" rel="noopener" aria-label="${label}" title="${label}"><i data-lucide="${icon}"></i></a>` : '';
  const connect = [
    m.email ? link('mailto:' + m.email, 'mail', 'Email') : '',
    link(m.facebook, 'facebook', 'Facebook'), link(m.instagram, 'instagram', 'Instagram'),
    link(m.linkedin, 'linkedin', 'LinkedIn'), link(m.bluesky, 'at-sign', 'Bluesky'),
  ].join('');

  $('#profile').innerHTML = `
    <button class="back" id="back"><i data-lucide="arrow-left"></i>All members</button>
    <div class="hero">
      <svg class="hero-waves" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true"><path d="M0 70 C 70 40, 130 100, 200 70 S 330 40, 400 70" /><path d="M0 92 C 80 62, 140 122, 210 92 S 340 62, 400 92" /></svg>
      ${logo(m, 'lg')}
    </div>
    <div class="p-head">
      <h2>${esc(m.name)}</h2>
      <div class="p-loc">${place(m, true) ? `<span class="p-place"><i data-lucide="map-pin"></i>${esc(place(m, true))}</span>` : ''}${m.scope ? `<span class="badge">${esc(m.scope)}</span>` : ''}${m.joined && m.joined <= 2010 ? '<span class="badge sun">Founding member</span>' : ''}</div>
    </div>
    ${stats.length ? `<div class="stats" style="grid-template-columns:repeat(${stats.length},1fr)">${stats.join('')}</div>` : ''}
    <div class="p-sec"><h3>About</h3><p>${esc(desc)}</p></div>
    ${m.issues.length ? `<div class="p-sec"><h3>Issue areas</h3>
      <div class="chips">${m.issues.map(i => `<span class="chip"><i data-lucide="${ISSUE_ICON[i]}"></i>${esc(i)}</span>`).join('')}</div>
    </div>` : ''}
    <div class="p-sec"><h3>Where they work</h3>
      <div class="area"><i data-lucide="map"></i><div><b>${esc(areaTitle)}</b>${areaSub ? `<small>${esc(areaSub)}</small>` : ''}</div></div>
    </div>
    ${m.highlight ? `<div class="p-sec"><h3>From the blog</h3>
      <a class="story-card" href="${esc(m.highlight)}" target="_blank" rel="noopener">
        <span class="thumb" style="background:var(--blue-50);display:grid;place-items:center"><i data-lucide="newspaper"></i></span>
        <span><small>Member highlight</small><b>Read the Choose Clean Water story</b></span>
      </a></div>` : ''}
    <div class="p-sec"><h3>Connect</h3>
      <div class="contact">
        ${m.web ? `<a class="btn btn-primary" href="${esc(m.web)}" target="_blank" rel="noopener"><i data-lucide="globe"></i>${esc(hostOf(m.web))}</a>` : ''}
        ${connect}
      </div>
      <div class="p-actions">
        ${m.counties.length || located(m) ? '<button class="btn btn-ghost btn-block" id="zoom-area"><i data-lucide="scan-search"></i>Zoom to area</button>' : ''}
        <button class="btn btn-ghost btn-block" id="print"><i data-lucide="download"></i>Profile PDF</button>
      </div>
    </div>`;
  $('#back').onclick = () => selectMember(null);
  if ($('#zoom-area')) $('#zoom-area').onclick = () => fitMember(m);
  $('#print').onclick = () => window.print();
  buildPrintSheet(m);
  $('#panel-scroll').scrollTop = 0;
  icons();
}

/* ---------------- map ---------------- */
function maskGeometry() {
  const holes = [];
  WS_FC.features.forEach(f => {
    const g = f.geometry;
    (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).forEach(poly => holes.push(poly[0]));
  });
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-90, 30], [-60, 30], [-60, 50], [-90, 50], [-90, 30]], ...holes] } };
}

function bboxOf(features) {
  let b = [180, 90, -180, -90];
  const walk = c => typeof c[0] === 'number' ? (b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]) : c.forEach(walk);
  features.forEach(f => walk(f.geometry.coordinates));
  return [[b[0], b[1]], [b[2], b[3]]];
}

function mapPadding() {
  if (P.get('maponly')) return { top: 20, bottom: 20, left: 20, right: 20 };
  const mobile = innerWidth <= 760;
  return mobile ? { top: 70, bottom: innerHeight * 0.46, left: 20, right: 20 } : { top: 100, bottom: 70, left: 40, right: 40 };
}

function pointsFC(arr) {
  return { type: 'FeatureCollection', features: arr.filter(located).map(m => ({ type: 'Feature', properties: { id: m.id, name: m.name, scope: m.scope }, geometry: { type: 'Point', coordinates: [m.lng, m.lat] } })) };
}

function computeCoverage(arr) {
  const c = {}, h = {}, s = {}, d = {};
  arr.forEach(m => {
    if ((m.wide || m.scope === 'State') && !S.wide) return;
    const hs = new Set(), ss = new Set(), ds = new Set();
    m.counties.forEach(f => {
      const k = COUNTY[f];
      if (!k || (S.states.size && !S.states.has(k.st))) return;
      c[f] = (c[f] || 0) + 1;
      if (k.huc8) hs.add(k.huc8);
      ss.add(k.st);
      (k.cds || []).forEach(x => ds.add(x));
    });
    hs.forEach(x => h[x] = (h[x] || 0) + 1);
    ss.forEach(x => s[x] = (s[x] || 0) + 1);
    ds.forEach(x => d[x] = (d[x] || 0) + 1);
  });
  return { county: c, huc8: h, state: s, congress: d };
}

function rampExpr(max) {
  const n = ['coalesce', ['feature-state', 'n'], 0];
  if (max <= 1) return ['case', ['<', n, 1], 'rgba(0,0,0,0)', RAMP[3]];
  const interp = ['interpolate', ['linear'], n];
  RAMP.forEach((c, i) => interp.push(1 + (max - 1) * i / (RAMP.length - 1), c));
  return ['case', ['<', n, 1], 'rgba(0,0,0,0)', interp];
}

function updateMap() {
  if (!map || !map.getSource('sel')) return;
  const res = filtered();
  map.getSource('members').setData(pointsFC(res));
  map.getSource('members-flat').setData(pointsFC(res));

  // coverage
  const cov = computeCoverage(res);
  const unit = S.boundary === 'watershed' ? 'huc8' : S.boundary === 'state' ? 'state' : S.boundary === 'congress' ? 'congress' : 'county';
  const src = { county: 'counties', huc8: 'huc8', state: 'states', congress: 'congress' };
  const vals = cov[unit];
  const max = Math.max(1, ...Object.values(vals));
  window._covMax = max;
  COUNTY_FC.features.forEach(f => map.setFeatureState({ source: 'counties', id: f.properties.fips }, { n: cov.county[f.properties.fips] || 0 }));
  HUC8_FC.features.forEach(f => map.setFeatureState({ source: 'huc8', id: f.properties.huc8 }, { n: cov.huc8[f.properties.huc8] || 0 }));
  STATES_FC.features.forEach(f => map.setFeatureState({ source: 'states', id: f.properties.st }, { n: cov.state[f.properties.st] || 0 }));
  CONGRESS_FC.features.forEach(f => map.setFeatureState({ source: 'congress', id: f.properties.cd }, { n: cov.congress[f.properties.cd] || 0 }));
  ['cov-counties', 'cov-huc8', 'cov-states', 'cov-congress'].forEach(id => {
    const on = S.view === 'coverage' && id === 'cov-' + src[unit];
    map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    if (on) map.setPaintProperty(id, 'fill-color', rampExpr(max));
  });

  // boundaries
  const show = { 'b-states': ['state', 'county', 'watershed', 'congress'], 'b-counties': ['county'], 'b-huc8': ['watershed'], 'b-congress': ['congress'], 'cd-labels': ['congress'] };
  Object.entries(show).forEach(([id, when]) => map.setLayoutProperty(id, 'visibility', when.includes(S.boundary) ? 'visible' : 'none'));
  map.setPaintProperty('b-states', 'line-opacity', S.boundary === 'state' ? 0.9 : 0.45);

  // members
  const hq = S.view === 'hq';
  ['clusters', 'cluster-count', 'pts'].forEach(id => map.setLayoutProperty(id, 'visibility', hq ? 'visible' : 'none'));
  map.setLayoutProperty('pts-flat', 'visibility', hq ? 'none' : 'visible');

  // selection
  const m = BY_ID[S.member];
  const fade = m ? 0.3 : 1;
  ['clusters', 'pts', 'pts-flat'].forEach(id => { map.setPaintProperty(id, 'circle-opacity', fade); map.setPaintProperty(id, 'circle-stroke-opacity', fade); });
  map.setPaintProperty('cluster-count', 'text-opacity', fade);
  map.setFilter('area-fill', ['in', ['get', 'fips'], ['literal', m ? m.counties : []]]);
  map.setFilter('area-line', ['in', ['get', 'fips'], ['literal', m ? m.counties : []]]);
  map.getSource('sel').setData(pointsFC(m ? [m] : []));
}

function fitMember(m) {
  if (!map) return;
  if (m.wide) return map.fitBounds(bboxOf(WS_FC.features), { padding: mapPadding(), duration: 900 });
  const fs = COUNTY_FC.features.filter(f => m.counties.includes(f.properties.fips));
  if (fs.length) return map.fitBounds(bboxOf(fs), { padding: mapPadding(), maxZoom: 8.6, duration: 900 });
  if (located(m)) map.flyTo({ center: [m.lng, m.lat], zoom: 9, padding: mapPadding(), duration: 900 });
}

function fitFilter() {
  if (S.states.size) {
    const fs = COUNTY_FC.features.filter(f => S.states.has(f.properties.st));
    if (fs.length) return map.fitBounds(bboxOf(fs), { padding: mapPadding(), duration: 900, maxZoom: 8 });
  }
  map.fitBounds(bboxOf(WS_FC.features), { padding: mapPadding(), duration: 900 });
}

function buildMap() {
  map = new maplibregl.Map({
    container: 'map',
    style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
    bounds: bboxOf(WS_FC.features),
    fitBoundsOptions: { padding: mapPadding() },
    attributionControl: { compact: true },
    preserveDrawingBuffer: true,
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  map.on('load', () => {
    const layers = map.getStyle().layers;
    const firstSymbol = layers.find(l => l.type === 'symbol')?.id;
    const fonts = layers.map(l => l.layout?.['text-font']).filter(f => Array.isArray(f) && !/Italic/.test(f.join()));
    labelFont = fonts.find(f => /Bold|Semibold/.test(f.join())) || fonts.find(f => /Medium/.test(f.join())) || fonts[0];
    layers.forEach(l => {
      if (l.id === 'background') map.setPaintProperty(l.id, 'background-color', '#F3F5F6');
      if (/water/.test(l.id) && l.type === 'fill') map.setPaintProperty(l.id, 'fill-color', '#CFE5F1');
      if (/waterway|river/.test(l.id) && l.type === 'line') map.setPaintProperty(l.id, 'line-color', '#A7D0E6');
      if (/boundary/.test(l.id) && l.type === 'line') map.setLayoutProperty(l.id, 'visibility', 'none');
      if (/poi|housenum/.test(l.id)) map.setLayoutProperty(l.id, 'visibility', 'none');
    });

    map.addSource('counties', { type: 'geojson', data: COUNTY_FC, promoteId: 'fips' });
    map.addSource('huc8', { type: 'geojson', data: HUC8_FC, promoteId: 'huc8' });
    map.addSource('states', { type: 'geojson', data: STATES_FC, promoteId: 'st' });
    map.addSource('congress', { type: 'geojson', data: CONGRESS_FC, promoteId: 'cd' });
    map.addSource('cd-pts', { type: 'geojson', data: { type: 'FeatureCollection', features: CONGRESS_FC.features.map(f => ({ type: 'Feature', properties: { cd: f.properties.cd }, geometry: { type: 'Point', coordinates: [f.properties.lx, f.properties.ly] } })) } });
    map.addSource('ws', { type: 'geojson', data: WS_FC });
    map.addSource('mask', { type: 'geojson', data: maskGeometry() });
    map.addSource('members', { type: 'geojson', data: pointsFC([]), cluster: true, clusterRadius: 34, clusterMaxZoom: 8 });
    map.addSource('members-flat', { type: 'geojson', data: pointsFC([]) });
    map.addSource('sel', { type: 'geojson', data: pointsFC([]) });

    const fillBase = { 'fill-opacity': 0.88, 'fill-color': 'rgba(0,0,0,0)' };
    map.addLayer({ id: 'cov-counties', type: 'fill', source: 'counties', paint: fillBase }, firstSymbol);
    map.addLayer({ id: 'cov-huc8', type: 'fill', source: 'huc8', paint: fillBase }, firstSymbol);
    map.addLayer({ id: 'cov-states', type: 'fill', source: 'states', paint: fillBase }, firstSymbol);
    map.addLayer({ id: 'cov-congress', type: 'fill', source: 'congress', paint: fillBase }, firstSymbol);
    map.addLayer({ id: 'area-fill', type: 'fill', source: 'counties', paint: { 'fill-color': '#187C3D', 'fill-opacity': 0.28 }, filter: ['in', 'fips', ''] }, firstSymbol);
    map.addLayer({ id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': '#F7F9FA', 'fill-opacity': 0.82 } });
    map.addLayer({ id: 'b-counties', type: 'line', source: 'counties', paint: { 'line-color': '#6E8797', 'line-width': 0.6, 'line-opacity': 0.55 } });
    map.addLayer({ id: 'b-huc8', type: 'line', source: 'huc8', paint: { 'line-color': '#2E97CC', 'line-width': 0.8, 'line-opacity': 0.38 } });
    map.addLayer({ id: 'b-congress', type: 'line', source: 'congress', paint: { 'line-color': '#7A4FA0', 'line-width': 1.2, 'line-opacity': 0.75, 'line-dasharray': [3, 2] } });
    map.addLayer({ id: 'b-states', type: 'line', source: 'states', paint: { 'line-color': '#00375C', 'line-width': 1.1, 'line-opacity': 0.45 } });
    map.addLayer({ id: 'area-line', type: 'line', source: 'counties', paint: { 'line-color': '#187C3D', 'line-width': 1.6 }, filter: ['in', 'fips', ''] });
    map.moveLayer('mask');
    map.addLayer({ id: 'ws-glow', type: 'line', source: 'ws', paint: { 'line-color': '#0094CF', 'line-width': 8, 'line-opacity': 0.14, 'line-blur': 3 } });
    map.addLayer({ id: 'ws-line', type: 'line', source: 'ws', paint: { 'line-color': '#00375C', 'line-width': 1.8 } });
    map.addLayer({
      id: 'cd-labels', type: 'symbol', source: 'cd-pts',
      layout: { 'text-field': ['get', 'cd'], 'text-font': labelFont, 'text-size': 11.5, 'text-letter-spacing': 0.05 },
      paint: { 'text-color': '#5B3A7A', 'text-halo-color': '#fff', 'text-halo-width': 2 },
    });
    map.addLayer({
      id: 'clusters', type: 'circle', source: 'members', filter: ['has', 'point_count'],
      paint: {
        'circle-color': '#00375C',
        'circle-radius': ['step', ['get', 'point_count'], 13, 5, 16, 15, 20, 35, 25],
        'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5,
      },
    });
    map.addLayer({
      id: 'cluster-count', type: 'symbol', source: 'members', filter: ['has', 'point_count'],
      layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': labelFont, 'text-size': 12.5, 'text-allow-overlap': true },
      paint: { 'text-color': '#fff' },
    });
    map.addLayer({
      id: 'pts', type: 'circle', source: 'members', filter: ['!', ['has', 'point_count']],
      paint: { 'circle-color': '#0094CF', 'circle-radius': 6.5, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
    });
    map.addLayer({
      id: 'pts-flat', type: 'circle', source: 'members-flat',
      paint: { 'circle-color': '#00375C', 'circle-radius': 3, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1, 'circle-opacity': 0.85 },
    });
    map.addLayer({ id: 'sel-halo', type: 'circle', source: 'sel', paint: { 'circle-color': '#F2B33D', 'circle-opacity': 0.35, 'circle-radius': 18 } });
    map.addLayer({ id: 'sel-pt', type: 'circle', source: 'sel', paint: { 'circle-color': '#00375C', 'circle-radius': 8, 'circle-stroke-color': '#F2B33D', 'circle-stroke-width': 3.5 } });

    // interactions
    map.on('click', 'clusters', e => {
      const f = e.features[0];
      map.getSource('members').getClusterExpansionZoom(f.properties.cluster_id).then(z => map.easeTo({ center: f.geometry.coordinates, zoom: z + 0.3 }));
    });
    map.on('click', 'pts', e => selectMember(e.features[0].properties.id));
    const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12 });
    ['pts', 'clusters'].forEach(id => {
      map.on('mouseenter', id, () => map.getCanvas().style.cursor = 'pointer');
      map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; tip.remove(); });
    });
    map.on('mousemove', 'pts', e => {
      const p = e.features[0].properties, m = BY_ID[p.id];
      tip.setLngLat(e.lngLat).setHTML(`<div class="tip"><b>${esc(m.name)}</b><span>${esc([place(m), m.scope].filter(Boolean).join(' · '))}</span></div>`).addTo(map);
    });
    ['cov-counties', 'cov-huc8', 'cov-states', 'cov-congress'].forEach(id => {
      map.on('mousemove', id, e => {
        const f = e.features[0], n = f.state.n || 0;
        const label = id === 'cov-counties' ? `${f.properties.name}${/city$/i.test(f.properties.name) ? '' : ' County'}, ${f.properties.st}` : id === 'cov-huc8' ? `${f.properties.name} subwatershed` : id === 'cov-congress' ? `Congressional district ${f.properties.cd}` : f.properties.name;
        tip.setLngLat(e.lngLat).setHTML(`<div class="tip"><span>${label}</span><div class="big">${n}</div><span>members working here</span></div>`).addTo(map);
      });
      map.on('mouseleave', id, () => tip.remove());
    });

    updateMap();
    renderLegend();
    if (BY_ID[S.member]) fitMember(BY_ID[S.member]);
    else if (S.states.size) fitFilter();
    map.once('idle', () => document.body.dataset.ready = '1');
  });
}

/* ---------------- state changes ---------------- */
function update({ refit = false } = {}) {
  shownCount = PAGE;
  renderFilters();
  renderResults();
  renderProfile();
  renderStory();
  updateMap();
  renderLegend();
  icons();
  syncUrl();
  if (refit && map) fitFilter();
}

function selectMember(id) {
  S.member = id;
  update();
  if (id) fitMember(BY_ID[id]); else fitFilter();
}

function bind() {
  $('#f-states').onclick = e => { const b = e.target.closest('[data-st]'); if (!b) return; toggle(S.states, b.dataset.st); update({ refit: true }); };
  $('#f-issues').onclick = e => { const b = e.target.closest('[data-issue]'); if (!b) return; toggle(S.issues, b.dataset.issue); update(); };
  $('#f-scopes').onclick = e => { const b = e.target.closest('[data-scope]'); if (!b) return; toggle(S.scopes, b.dataset.scope); update(); };
  $('#more-issues').onclick = () => { S.allIssues = !S.allIssues; renderFilters(); icons(); };
  document.querySelectorAll('.mode button').forEach(b => b.onclick = () => { S.view = b.dataset.view; update(); });
  $('#f-boundary').onclick = e => { const b = e.target.closest('[data-b]'); if (!b) return; S.boundary = b.dataset.b; update(); };
  $('#clear').onclick = () => { S.states.clear(); S.issues.clear(); S.scopes.clear(); S.q = ''; $('#search').value = ''; update({ refit: true }); };
  $('#search').oninput = e => { S.q = e.target.value.trim(); update(); };
  $('#results').onclick = e => { const c = e.target.closest('.card'); if (c) selectMember(c.dataset.id); };
  $('#results').onmouseover = e => {
    const c = e.target.closest('.card'); if (!c || !map || S.member) return;
    map.getSource('sel').setData(pointsFC([BY_ID[c.dataset.id]]));
  };
  $('#results').onmouseleave = () => { if (!S.member && map) map.getSource('sel').setData(pointsFC([])); };
  $('#btn-report').onclick = () => {
    const p = new URLSearchParams(location.search); p.delete('member'); p.delete('embed');
    window.open('report.html?' + p.toString(), '_blank');
  };
  $('#btn-share').onclick = async e => {
    const b = e.currentTarget, label = b.querySelector('span');
    const url = location.href.replace(/([?&])embed=1&?/, '$1').replace(/[?&]$/, '');
    try { await navigator.clipboard.writeText(url); label.textContent = 'Link copied'; } catch { prompt('Copy this link:', url); }
    setTimeout(() => label.textContent = 'Share', 1800);
  };
  $('#btn-about').onclick = () => $('#about').showModal();
  $('#about-close').onclick = () => $('#about').close();
  $('#about').onclick = e => { if (e.target === $('#about')) $('#about').close(); };
  $('#sheet-handle').onclick = () => $('#panel').classList.toggle('full');
  if (P.get('sheet') === 'full') $('#panel').classList.add('full');
}
const toggle = (set, v) => set.has(v) ? set.delete(v) : set.add(v);

/* ---------------- boot ---------------- */
(async function boot() {
  const get = u => fetch(u).then(r => r.json());
  [WS_FC, COUNTY_FC, HUC8_FC, STATES_FC, CONGRESS_FC] = await Promise.all(['data/watershed.geojson', 'data/counties.geojson', 'data/huc8.geojson', 'data/states.geojson', 'data/congress.geojson'].map(get));
  COUNTY_FC.features.forEach(f => COUNTY[f.properties.fips] = f.properties);
  DATA = await loadMembers();
  MEMBERS = (DATA.members || []).map(m => ({ issues: [], counties: [], states: [], ...m }));
  MEMBERS.forEach(m => BY_ID[m.id] = m);
  if (S.member && !BY_ID[S.member]) S.member = null;
  const n = MEMBERS.length;
  $('#subtitle').textContent = n ? `${n} organizations working for clean water across the Chesapeake Bay watershed` : 'Organizations working for clean water across the Chesapeake Bay watershed';
  const flag = DATA.preview ? 'Local preview · includes unpublished members' : SITE_FLAG;
  $('#site-flag').textContent = flag; $('#site-flag').hidden = !flag;
  if (DATA.generatedAt) $('#updated').textContent = new Date(DATA.generatedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  $('#search').value = S.q;
  bind();
  update();
  buildMap();
})();


/* ---------------- printable member profile (Profile PDF) ---------------- */
function miniMap(m) {
  const focus = m.wide ? null : new Set(m.counties);
  let b = [180, 90, -180, -90];
  const walk = c => typeof c[0] === 'number' ? (b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]) : c.forEach(walk);
  WS_FC.features.forEach(f => walk(f.geometry.coordinates));
  const k0 = Math.cos(((b[1] + b[3]) / 2) * Math.PI / 180), W = 300, pad = 6, sx = (W - pad * 2) / ((b[2] - b[0]) * k0);
  const H = Math.round((b[3] - b[1]) * sx + pad * 2);
  const pr = ([x, y]) => [((x - b[0]) * k0 * sx + pad).toFixed(1), ((b[3] - y) * sx + pad).toFixed(1)];
  const path = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(poly => poly.map(r => 'M' + r.map(pr).join('L') + 'Z').join('')).join('');
  const inWs = located(m) && m.lng >= b[0] && m.lng <= b[2] && m.lat >= b[1] && m.lat <= b[3];
  const dot = inWs ? (() => { const [x, y] = pr([m.lng, m.lat]); return `<circle cx="${x}" cy="${y}" r="4.5" fill="#F2B33D" stroke="#00375C" stroke-width="1.6"/>`; })() : '';
  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    ${m.wide ? `<path d="${WS_FC.features.map(f => path(f.geometry)).join('')}" fill="#A9D7EE"/>`
      : COUNTY_FC.features.map(f => `<path d="${path(f.geometry)}" fill="${focus.has(f.properties.fips) ? '#2E97CC' : '#EEF2F5'}" stroke="#fff" stroke-width="0.5"/>`).join('')}
    <path d="${WS_FC.features.map(f => path(f.geometry)).join('')}" fill="none" stroke="#00375C" stroke-width="1.2"/>${dot}</svg>`;
}

function buildPrintSheet(m) {
  const cs = m.counties.map(f => COUNTY[f]).filter(Boolean);
  const statesServed = (m.states || []).map(s => STATE_NAME[s] || s);
  const area = m.areaType === 'National' ? 'National, including the Chesapeake Bay watershed'
    : m.wide ? 'Entire Chesapeake Bay watershed'
      : m.areaType === 'Statewide' ? `Statewide: ${joinWords(statesServed) || STATE_NAME[m.st] || ''}`
        : cs.length ? joinWords(cs.map(c => `${c.name}${/city$/i.test(c.name) || c.st === 'DC' ? '' : ' County'}, ${c.st}`)) : 'Not listed yet';
  const links = [['Website', m.web], ['Email', m.email], ['Facebook', m.facebook], ['Instagram', m.instagram], ['LinkedIn', m.linkedin], ['Bluesky', m.bluesky]]
    .filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</dd></div>`).join('');
  const facts = [['Organization type', m.scope], ['Headquarters', place(m, true)], ['Founded', m.founded], ['In coalition since', m.joined], ['Members & supporters', m.supporters && m.supporters.toLocaleString('en-US')], ['Staff', m.staff]]
    .filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('');
  const url = location.origin + location.pathname + '?member=' + encodeURIComponent(m.id);
  const today = new Date().toLocaleDateString('en-US', { dateStyle: 'long' });
  $('#print-sheet').innerHTML = `
    <header class="ps-head"><img src="${CCW_LOGO}" alt="Choose Clean Water Coalition"><div>Coalition Member Profile<br>${today}</div></header>
    <section class="ps-title">
      ${logo(m, 'ps-logo')}
      <div><h1>${esc(m.name)}</h1><p>${esc([place(m, true), m.scope ? m.scope + ' organization' : ''].filter(Boolean).join(' · '))}</p></div>
    </section>
    <div class="ps-grid">
      <div class="ps-main">
        <h2>About</h2><p class="ps-desc">${esc(m.desc || `${m.name} is a member of the Choose Clean Water Coalition.`)}</p>
        ${m.issues.length ? `<h2>Issue areas</h2><ul class="ps-issues">${m.issues.map(i => `<li><i data-lucide="${ISSUE_ICON[i]}"></i>${esc(i)}</li>`).join('')}</ul>` : ''}
        <h2>Where they work</h2><p class="ps-area">${esc(area)}${m.areaNotes ? `<br><span>${esc(m.areaNotes)}</span>` : ''}</p>
      </div>
      <aside class="ps-side">
        <div class="ps-map">${miniMap(m)}<div class="ps-key"><span class="sw"></span>Service area <span class="pt"></span>Headquarters</div></div>
        ${facts ? `<h2>At a glance</h2><dl>${facts}</dl>` : ''}
        ${links ? `<h2>Connect</h2><dl>${links}</dl>` : ''}
      </aside>
    </div>
    <footer class="ps-foot"><span>Choose Clean Water Coalition · choosecleanwater.org</span><span>${esc(url)}</span></footer>`;
  icons();
}
