# Choose Clean Water Coalition: Member Map

An interactive map of Choose Clean Water Coalition member organizations across the Chesapeake Bay watershed. Coalition staff manage member information in Airtable. A nightly GitHub Action publishes it to this static site on Cloudflare.

**Live (test):** https://ccwc-member-map.dawes.workers.dev

> **Status:** test build. Member data is still under CCWC review, and the map shows only members marked **Publish on Map**.

## How it works

```
Airtable (Members table)
   │  nightly, or "Run workflow" on demand: read-only token
   ▼
scripts/sync.mjs ── keeps only "Publish on Map" rows and public fields
   │                 caches logos (Airtable file links expire)
   ▼
public/data/members.json + public/logos/   (committed by the Action)
   │
   ▼
Cloudflare (Workers static assets, Cloudflare's current Pages hosting): no server code, no live Airtable calls
```

- **Publish / unpublish:** check or uncheck **Publish on Map** in Airtable. The change appears after the next nightly run, or right away if someone clicks **Actions → Sync from Airtable and deploy → Run workflow**.
- **Public fields only:** internal notes, contacts, street addresses and review flags are never requested from Airtable.
- **API budget:** one sync uses about 4 Airtable API calls, which fits within the free plan's 1,000 calls/month.

## Pages

| Page | What it is |
| --- | --- |
| `index.html` | The full map: search, filters, Headquarters / Where they work views, and member profiles |
| `index.html?embed=1` | Compact version for embedding on choosecleanwater.org (see `embed-demo.html`) |
| `report.html` | Printable Member Snapshot report for the current filters |

Filters are kept in the URL (`?state=PA&issue=Agriculture&view=coverage&boundary=county`), so any view can be shared or embedded.

## Background layers

`npm run layers` rebuilds the boundary files in `public/data/` from public sources:

| File | Source |
| --- | --- |
| `watershed.geojson` | USGS Watershed Boundary Dataset: union of HUC4 0205–0208 |
| `huc4.geojson`, `huc8.geojson` | USGS WBD subregions and subbasins |
| `states.geojson`, `counties.geojson` | U.S. Census TIGERweb (the 168 watershed counties) |
| `congress.geojson` | U.S. Census TIGERweb, 120th Congress districts that touch the watershed |

## Setup (one time)

1. **Airtable token:** at airtable.com/create/tokens, create a token with scope `data.records:read` and access to the **CCWC Member Map** base only.
2. **Cloudflare token:** in the Cloudflare dashboard (My Profile → API Tokens), create a token from the **Edit Cloudflare Workers** template (or Account → Workers Scripts → Edit), limited to this account.
3. Add both as repository secrets (you will be prompted to paste each value):
   ```bash
   gh secret set AIRTABLE_TOKEN --repo rdawes1/ccwc-member-map
   gh secret set CLOUDFLARE_API_TOKEN --repo rdawes1/ccwc-member-map
   ```
4. Repository variables `AIRTABLE_BASE_ID` and `CLOUDFLARE_ACCOUNT_ID` are already set.

## Local development

```bash
npm install
npm run dev                  # http://localhost:8766
npm run deploy               # manual deploy (needs `wrangler login`)
```

To preview **all** members locally, including unpublished ones, put `AIRTABLE_TOKEN` and `AIRTABLE_BASE_ID` in a `.env` file (gitignored), then:

```bash
node scripts/sync.mjs --preview   # writes members.preview.json + preview-logos/ (gitignored, never deployed)
```

and open `http://localhost:8766/?preview=1`. Preview mode only works on localhost.

## Credits

Built by Common Logic LLC for the Choose Clean Water Coalition. Basemap © OpenStreetMap contributors, © CARTO. Map rendering by MapLibre GL JS. Icons by Lucide.
