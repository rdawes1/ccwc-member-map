/* Member Snapshot report — builds a print-ready, branded summary from the
   same filters as the map (state / issue / organization type). */

const P = new URLSearchParams(location.search);
const list = v => (v ? v.split(',').filter(Boolean) : []);
const F = { states: new Set(list(P.get('state'))), issues: new Set(list(P.get('issue'))), scopes: new Set(list(P.get('scope'))) };
const RAMP = ['#DCEFF8', '#A9D7EE', '#6CB9E0', '#2E97CC', '#0B6FA5', '#00375C'];
const LOGO_COLORS = ['#00375C', '#0094CF', '#187C3D', '#0B4A73', '#2F7FA6', '#1E5E46', '#7A5A12'];
const ICON = Object.fromEntries(ISSUES.map(i => [i.key, i.icon]));
const NAME = Object.fromEntries(STATES.map(s => [s.st, s.name]));
const LOGO = CCW_LOGO;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const joinWords = a => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const initials = n => { const w = n.replace(/[^A-Za-z ]/g, ' ').split(/\s+/).filter(x => x && !/^(of|the|for|and)$/i.test(x)); return ((w[0]?.[0] || '') + (w[1]?.[0] || '')).toUpperCase(); };
const fmt = n => n.toLocaleString('en-US');

(async function () {
  const get = u => fetch(u).then(r => r.json());
  const [WS, CFC] = await Promise.all([get('data/watershed.geojson'), get('data/counties.geojson')]);
  const COUNTY = {}; CFC.features.forEach(f => COUNTY[f.properties.fips] = f.properties);
  const DATA = await loadMembers();
  const ALL = (DATA.members || []).map(m => ({ issues: [], counties: [], states: [], ...m }));
  const back = new URLSearchParams(location.search); document.getElementById('back-map').href = 'index.html' + (back.toString() ? '?' + back : '');

  const inArea = m => !F.states.size || m.wide || F.states.has(m.st) || m.counties.some(f => F.states.has(COUNTY[f]?.st));
  const res = ALL.filter(m => inArea(m) && (!F.issues.size || m.issues.some(i => F.issues.has(i))) && (!F.scopes.size || F.scopes.has(m.scope)))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (!ALL.length) { document.getElementById('pages').innerHTML = `<section class="page"><div class="empty-r"><h1>No members are published yet</h1><p class="lede" style="margin:12px auto">Reports are built from members marked “Publish on Map” in Airtable.</p></div></section>`; lucide.createIcons(); document.body.dataset.ready = '1'; return; }
  const placeName = F.states.size ? joinWords([...F.states].map(s => NAME[s])) : 'the Chesapeake Bay Watershed';
  const focusCounties = CFC.features.filter(f => !F.states.size || F.states.has(f.properties.st));
  const hq = res.filter(m => !F.states.size || F.states.has(m.st)).length;
  const cov = {}; res.filter(m => !m.wide).forEach(m => m.counties.forEach(f => cov[f] = (cov[f] || 0) + 1));
  const covered = focusCounties.filter(f => cov[f.properties.fips]).length;
  const supporters = res.reduce((a, m) => a + (m.supporters || 0), 0);

  const title = F.issues.size
    ? `${joinWords([...F.issues])} in ${placeName}`
    : `Coalition members in ${placeName}`;
  document.title = title + ' · Member Snapshot';
  document.getElementById('tb-filters').textContent = '· ' + title;

  /* ---- SVG map ---- */
  const feats = F.states.size ? focusCounties : CFC.features;
  let b = [180, 90, -180, -90];
  const walk = c => typeof c[0] === 'number' ? (b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]) : c.forEach(walk);
  feats.forEach(f => walk(f.geometry.coordinates));
  const k0 = Math.cos(((b[1] + b[3]) / 2) * Math.PI / 180);
  const W = 400, pad = 10, sx = (W - pad * 2) / ((b[2] - b[0]) * k0);
  const H = Math.round((b[3] - b[1]) * sx + pad * 2);
  const pr = ([x, y]) => [((x - b[0]) * k0 * sx + pad).toFixed(1), ((b[3] - y) * sx + pad).toFixed(1)];
  const path = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(poly => poly.map(r => 'M' + r.map(pr).join('L') + 'Z').join('')).join('');
  const max = Math.max(1, ...focusCounties.map(f => cov[f.properties.fips] || 0));
  const colorFor = n => !n ? '#F1F4F6' : RAMP[Math.min(5, Math.floor((n / max) * 5.999))];
  const svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    ${CFC.features.map(f => {
      const focus = !F.states.size || F.states.has(f.properties.st);
      return `<path d="${path(f.geometry)}" fill="${focus ? colorFor(cov[f.properties.fips]) : '#F7F8F9'}" stroke="#fff" stroke-width="0.6"/>`;
    }).join('')}
    <path d="${WS.features.map(f => path(f.geometry)).join('')}" fill="none" stroke="#00375C" stroke-width="1.4"/>
    ${res.filter(m => Number.isFinite(m.lng) && m.lng >= b[0] && m.lng <= b[2] && m.lat >= b[1] && m.lat <= b[3]).map(m => { const [x, y] = pr([m.lng, m.lat]); return `<circle cx="${x}" cy="${y}" r="2.6" fill="#F2B33D" stroke="#00375C" stroke-width="0.9"/>`; }).join('')}
  </svg>`;

  /* ---- issue bars ---- */
  const counts = ISSUES.map(i => ({ ...i, n: res.filter(m => m.issues.includes(i.key)).length })).sort((a, b) => b.n - a.n);
  const top = counts[0].n || 1;
  const bars = counts.map((c, i) => `<div class="bar ${F.issues.has(c.key) ? 'top' : ''}"><span class="lbl"><i data-lucide="${c.icon}"></i>${c.key}</span><div class="track"><div class="fill" style="width:${(c.n / top * 100).toFixed(1)}%"></div></div><span class="v">${c.n}</span></div>`).join('');
  const types = SCOPES.map(s => `<div><b>${res.filter(m => m.scope === s).length}</b><span>${s}</span></div>`).join('');

  const topCounties = focusCounties.map(f => ({ ...f.properties, n: cov[f.properties.fips] || 0 })).sort((a, b) => b.n - a.n).slice(0, 3);
  const gaps = focusCounties.filter(f => !cov[f.properties.fips]).length;

  const head = (pg) => `<div class="r-head"><img src="${LOGO}" alt="Choose Clean Water Coalition"><div class="meta">Member Snapshot Report<br>Generated ${new Date().toLocaleDateString('en-US', { dateStyle: 'long' })}<br>Page ${pg}</div></div>`;
  const foot = `<div class="foot"><span>Choose Clean Water Coalition · choosecleanwater.org</span><span>Source: Coalition member records${DATA.generatedAt ? ' as of ' + new Date(DATA.generatedAt).toLocaleDateString('en-US', { dateStyle: 'medium' }) : ''}</span></div>`;

  let html = `<section class="page"><div class="wave"></div>${head(1)}
    <div class="eyebrow">Member Snapshot${F.scopes.size ? ' · ' + joinWords([...F.scopes]) + ' organizations' : ''}</div>
    <h1>${title}</h1>
    <p class="lede">${res.length} Choose Clean Water Coalition members work ${F.issues.size ? 'on ' + joinWords([...F.issues].map(s => s.toLowerCase())) + ' ' : ''}in ${placeName}${supporters >= 1000 ? `, together representing more than ${fmt(Math.round(supporters / 1000) * 1000)} members and supporters` : ''}. Together they speak with one voice for clean rivers and streams in every community.</p>
    <div class="kpis">
      <div class="kpi lead"><b>${res.length}</b><span>Coalition members working here</span></div>
      <div class="kpi"><b>${hq}</b><span>Headquartered in ${F.states.size ? (F.states.size === 1 ? NAME[[...F.states][0]] : 'these states') : 'the watershed'}</span></div>
      <div class="kpi"><b>${covered}<small style="font-size:16px;color:var(--muted)">/${focusCounties.length}</small></b><span>Counties with a local or state member</span></div>
      ${supporters >= 1000 ? `<div class="kpi"><b>${supporters >= 1e6 ? (supporters / 1e6).toFixed(1) + 'M' : Math.round(supporters / 1000) + 'k'}</b><span>Combined members &amp; supporters</span></div>` : `<div class="kpi"><b>${res.filter(m => m.wide || m.areaType === 'Statewide').length}</b><span>Statewide, regional &amp; national members</span></div>`}
    </div>
    <div class="grid2">
      <div class="sec"><h2>Where members work</h2>
        <div class="mapbox">${svg}
          <div class="maplegend"><span>Fewer</span><div class="ramp">${RAMP.map(c => `<span style="background:${c}"></span>`).join('')}</div><span>More members per county</span>
          <span style="margin-left:auto;display:flex;align-items:center;gap:5px"><svg width="10" height="10"><circle cx="5" cy="5" r="3.5" fill="#F2B33D" stroke="#00375C"/></svg>Headquarters</span></div>
        </div>
      </div>
      <div class="sec"><h2>Issue areas</h2><div class="bars">${bars}</div>
        <h2 style="margin-top:20px">Organization type</h2><div class="types" style="margin-top:0">${types}</div>
      </div>
    </div>
    <div class="callout"><i data-lucide="sparkles"></i><div><b>Coverage highlights.</b> ${topCounties.map(c => `${c.name}${/city$/i.test(c.name) || c.st === 'DC' ? '' : ' County'} (${c.n})`).join(', ')} have the most locally focused members. ${gaps ? `${gaps} ${gaps === 1 ? 'county has' : 'counties have'} no local or state-level member — potential priorities for coalition outreach.` : 'Every county has at least one local or state-level member.'}</div></div>
    ${foot}</section>`;

  const logoCell = m => m.logo ? `<span class="logo img"><img src="${esc(m.logo)}" alt=""></span>` : `<span class="logo" style="background:${LOGO_COLORS[hash(m.name) % LOGO_COLORS.length]}">${esc(initials(m.name))}</span>`;
  const rows = m => `<tr><td class="org">${logoCell(m)}${esc(m.name)}</td><td>${esc(m.city ? m.city + ', ' + m.st : (m.st || ''))}</td><td>${esc(m.scope || '')}</td><td><span class="ic">${m.issues.map(i => `<i data-lucide="${ICON[i]}"></i>`).join('')}</span></td><td style="text-align:right;font-variant-numeric:tabular-nums">${m.supporters ? fmt(m.supporters) : '—'}</td></tr>`;
  const per = 26;
  for (let i = 0, pg = 2; i < res.length; i += per, pg++) {
    html += `<section class="page">${head(pg)}
      <div class="eyebrow">Member directory${i ? ' (continued)' : ''}</div>
      <table><thead><tr><th>Organization</th><th>Headquarters</th><th>Type</th><th>Issue areas</th><th style="text-align:right">Members</th></tr></thead>
      <tbody>${res.slice(i, i + per).map(rows).join('')}</tbody></table>${foot}</section>`;
    if (P.get('pages') && pg >= +P.get('pages')) break;
  }
  document.getElementById('pages').innerHTML = html;
  lucide.createIcons();
  document.body.dataset.ready = '1';
})();
