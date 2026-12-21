// Fetches and prepares the map's boundary layers from public federal services.
//   States, counties, 120th Congressional Districts: U.S. Census TIGERweb
//   Watershed outline and HUC-8 subwatersheds: USGS Watershed Boundary Dataset
// Output: public/data/*.geojson. Run rarely (boundaries change about once a decade):
//   npm run layers
import fs from 'node:fs';
import * as turf from '@turf/turf';

const OUT = new URL('../public/data/', import.meta.url);
const TIGER = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb';
const WBD = 'https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer';
const STATES = { 11: 'DC', 10: 'DE', 24: 'MD', 36: 'NY', 42: 'PA', 51: 'VA', 54: 'WV' };
const HUC4 = { '0205': 'Susquehanna', '0206': 'Upper Chesapeake', '0207': 'Potomac', '0208': 'Lower Chesapeake' };
const OFFSET = 0.0008; // ~80 m generalization: crisp at regional zooms, small files
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function query(layerUrl, where, outFields, offset = OFFSET) {
  const feats = [];
  for (let start = 0; ; start += 1000) {
    const p = new URLSearchParams({ where, outFields, returnGeometry: 'true', outSR: '4326', geometryPrecision: '5', maxAllowableOffset: String(offset), resultOffset: String(start), resultRecordCount: '1000', f: 'geojson' });
    let j;
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const r = await fetch(`${layerUrl}/query`, { method: 'POST', body: p, signal: AbortSignal.timeout(120000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        j = await r.json(); if (j.error) throw new Error(JSON.stringify(j.error));
        break;
      } catch (e) { if (attempt === 5) throw e; console.log(`  retry ${attempt}: ${e.message}`); await sleep(3000 * attempt); }
    }
    feats.push(...j.features);
    if (!j.properties?.exceededTransferLimit && j.features.length < 1000) break;
  }
  return feats;
}
const round = g => JSON.parse(JSON.stringify(g, (k, v) => typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v));
const save = (name, feats) => { const fc = round(turf.featureCollection(feats)); fs.writeFileSync(new URL(name, OUT), JSON.stringify(fc)); console.log(`  ${name}: ${feats.length} features, ${(JSON.stringify(fc).length / 1024).toFixed(0)} KB`); };
const labelPt = f => { const p = turf.pointOnFeature(f).geometry.coordinates; return [+p[0].toFixed(3), +p[1].toFixed(3)]; };
const overlaps = (a, b, minShare = 0.01) => {
  if (!turf.booleanIntersects(a, b)) return false;
  try { const i = turf.intersect(turf.featureCollection([a, b])); return !!i && turf.area(i) / turf.area(a) >= minShare; } catch { return true; }
};

// Watershed counties: keep the exact set used for the Airtable "Counties Served" pick list.
const PICKLIST = JSON.parse(fs.readFileSync(new URL('./county-fips.json', import.meta.url)));

console.log('Watershed (USGS WBD HUC-4)…');
const huc4 = [];
for (const h of Object.keys(HUC4)) huc4.push(...await query(`${WBD}/2`, `huc4='${h}'`, 'huc4,name'));
const watershed = turf.union(turf.featureCollection(huc4.map(f => turf.feature(f.geometry))));
watershed.properties = { name: 'Chesapeake Bay Watershed' };
save('watershed.geojson', [watershed]);
save('huc4.geojson', huc4.map(f => turf.feature(f.geometry, { huc4: f.properties.huc4, name: HUC4[f.properties.huc4] || f.properties.name })));

console.log('Subwatersheds (USGS WBD HUC-8)…');
const huc8 = [];
for (const h of Object.keys(HUC4)) huc8.push(...await query(`${WBD}/4`, `huc8 LIKE '${h}%'`, 'huc8,name'));
const huc8F = huc8.map(f => turf.feature(f.geometry, { huc8: f.properties.huc8, name: f.properties.name }));
save('huc8.geojson', huc8F);

console.log('States (TIGERweb)…');
const states = await query(`${TIGER}/State_County/MapServer/0`, `STATE IN ('${Object.keys(STATES).join("','")}')`, 'STATE,NAME,STUSAB', 0.0015);
save('states.geojson', states.map(f => turf.feature(f.geometry, { st: f.properties.STUSAB, name: f.properties.NAME })));

console.log('Congressional districts, 120th Congress (TIGERweb)…');
const cds = await query(`${TIGER}/Legislative/MapServer/0`, `STATE IN ('${Object.keys(STATES).join("','")}')`, 'STATE,CD120,NAME,GEOID');
const cdF = cds.filter(f => turf.booleanIntersects(f, watershed)).map(f => {
  const st = STATES[+f.properties.STATE], n = f.properties.CD120;
  const cd = n === '98' || n === '00' ? `${st}-AL` : `${st}-${+n}`;
  const [lx, ly] = labelPt(f);
  return turf.feature(f.geometry, { cd, name: n === '98' ? 'Delegate District (at Large)' : f.properties.NAME, st, lx, ly });
}).filter(f => overlaps(f, watershed, 0.005));
save('congress.geojson', cdF);

console.log('Counties (TIGERweb)…');
const counties = await query(`${TIGER}/State_County/MapServer/1`, `GEOID IN ('${PICKLIST.join("','")}')`, 'GEOID,BASENAME,NAME,STATE');
const missing = PICKLIST.filter(id => !counties.find(c => c.properties.GEOID === id));
if (missing.length) console.log('  WARNING: not found:', missing.join(', '));
const cF = counties.map(f => {
  const fips = f.properties.GEOID, st = STATES[+f.properties.STATE];
  const pt = turf.pointOnFeature(f);
  const h = huc8F.find(w => turf.booleanPointInPolygon(pt, w)) || huc8F.find(w => turf.booleanIntersects(f, w));
  const [cx, cy] = labelPt(f);
  return turf.feature(f.geometry, {
    fips, name: f.properties.NAME.replace(/ County$/, ''), st, huc8: h?.properties.huc8 || null, cx, cy,
    cds: cdF.filter(d => d.properties.st === st && overlaps(f, d, 0.02)).map(d => d.properties.cd),
  });
});
save('counties.geojson', cF);
console.log('Done.');
