/* Shared configuration and data loading for the map and the report. */

const ISSUES = [
  { key: 'Agriculture',            icon: 'wheat' },
  { key: 'Stormwater',             icon: 'cloud-rain' },
  { key: 'Wastewater',             icon: 'factory' },
  { key: 'Drinking Water',         icon: 'glass-water' },
  { key: 'Environmental Justice',  icon: 'scale' },
  { key: 'Land & Forests',         icon: 'trees' },
  { key: 'Fish & Wildlife',        icon: 'fish' },
  { key: 'Climate Resilience',     icon: 'thermometer-sun' },
  { key: 'Toxics & Plastics',      icon: 'flask-conical' },
  { key: 'Monitoring & Science',   icon: 'microscope' },
  { key: 'Education & Outreach',   icon: 'graduation-cap' },
  { key: 'Recreation & Access',    icon: 'sailboat' },
];

const SCOPES = ['Local', 'State', 'Regional', 'National'];

const STATES = [
  { st: 'DC', name: 'District of Columbia' }, { st: 'DE', name: 'Delaware' },
  { st: 'MD', name: 'Maryland' }, { st: 'NY', name: 'New York' },
  { st: 'PA', name: 'Pennsylvania' }, { st: 'VA', name: 'Virginia' },
  { st: 'WV', name: 'West Virginia' },
];

const CCW_LOGO = 'https://images.squarespace-cdn.com/content/v1/5942af072994ca6253840fc1/02f7affa-6dfe-4989-9486-cbc342799f13/CCW_Logo_spaced_3752x932_transparent.png?format=750w';

/* Shown as a small flag on the map while the data is being reviewed. Set to '' to hide. */
const SITE_FLAG = 'Test site · member data under review';

/* Members come from data/members.json, written by the nightly Airtable sync
   (scripts/sync.mjs). Only rows with "Publish on Map" checked are included.
   On localhost, ?preview=1 loads members.preview.json (all rows, never deployed). */
async function loadMembers() {
  const preview = new URLSearchParams(location.search).get('preview') === '1' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const url = preview ? 'data/members.preview.json' : 'data/members.json';
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) return { members: [], generatedAt: null, preview };
  const d = await r.json();
  return { ...d, preview };
}
