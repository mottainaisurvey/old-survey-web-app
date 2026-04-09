/**
 * arcgisBackfill.mjs
 *
 * One-time backfill script: enriches all existing Customer Layer records
 * with geographic fields (lga_name, lga_code, state_code, country,
 * ward_code, ward_name, Lat, Long) by querying the Footprint Polygon Layer.
 *
 * Usage:
 *   node arcgisBackfill.mjs [--dry-run] [--batch=50] [--start=0]
 *
 * Options:
 *   --dry-run      Log what would be updated without writing to ArcGIS
 *   --batch=N      Number of Customer Layer records to process per ArcGIS page (default: 100)
 *   --start=N      Skip the first N records (resume from offset)
 *
 * Run from: /var/www/upwork.kowope.xyz/
 * Estimated time: ~30-60 min for 12,616 records (rate-limited to 2 req/s)
 */

import https from 'https';
import { URL, URLSearchParams } from 'url';

// ── Configuration ───────────────────────────────────────────────────────────
const ARCGIS_USERNAME = 'mottainai';
const ARCGIS_PASSWORD = 'MottainaI(2025)_Recycling@?';
const TOKEN_URL       = 'https://www.arcgis.com/sharing/rest/generateToken';

const POLYGON_LAYER_URL =
  'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Nigeria_Building_Footprints/FeatureServer/0';
const CUSTOMER_LAYER_URL =
  'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Customer_Layer_gdb/FeatureServer/0';

// Parse CLI args
const args = process.argv.slice(2);
const DRY_RUN   = args.includes('--dry-run');
const BATCH     = parseInt((args.find(a => a.startsWith('--batch=')) || '--batch=100').split('=')[1], 10);
const START_AT  = parseInt((args.find(a => a.startsWith('--start=')) || '--start=0').split('=')[1], 10);
const DELAY_MS  = 500; // 500ms between ArcGIS calls = 2 req/s max

console.log(`[Backfill] Starting${DRY_RUN ? ' (DRY RUN)' : ''} | batch=${BATCH} | start=${START_AT}`);

// ── HTTP helpers ─────────────────────────────────────────────────────────────
function httpsRequest(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request(
      { hostname: u.hostname, path: u.pathname + u.search, method: options.method || 'GET', headers: options.headers || {} },
      (res) => {
        let data = '';
        res.on('data', c => data += c);
        res.on('end', () => { try { resolve(JSON.parse(data)); } catch { resolve({ raw: data }); } });
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function post(url, params) {
  const body = new URLSearchParams(params).toString();
  return httpsRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) },
  }, body);
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ── Token management ─────────────────────────────────────────────────────────
let _token = null;
let _tokenExpiry = 0;

async function getToken() {
  const now = Date.now();
  if (_token && now < _tokenExpiry) return _token;
  const r = await post(TOKEN_URL, {
    username: ARCGIS_USERNAME, password: ARCGIS_PASSWORD,
    referer: 'https://www.arcgis.com', f: 'json',
  });
  if (r.error || !r.token) throw new Error(`Token error: ${JSON.stringify(r.error || r)}`);
  _token = r.token;
  _tokenExpiry = now + (r.expires ? r.expires - now - 300000 : 55 * 60 * 1000);
  return _token;
}

// ── Fetch geo fields from Footprint Polygon Layer ────────────────────────────
async function fetchGeoFields(arcgisBuildingId, token) {
  const safeId = arcgisBuildingId.replace(/'/g, "''");
  const params = new URLSearchParams({
    where: `building_id = '${safeId}'`,
    outFields: 'lga_name,lga_code,state_code,country,ward_code,ward_name',
    returnGeometry: 'true',
    geometryType: 'esriGeometryPolygon',
    outSR: '4326',
    resultRecordCount: '1',
    f: 'json',
    token,
  });
  const r = await httpsRequest(`${POLYGON_LAYER_URL}/query?${params.toString()}`);
  if (r.error || !r.features || r.features.length === 0) return null;

  const feat = r.features[0];
  const attr = feat.attributes || {};

  let lat = null, lon = null;
  if (feat.geometry && feat.geometry.rings && feat.geometry.rings.length > 0) {
    const ring = feat.geometry.rings[0];
    if (ring.length > 0) {
      lon = parseFloat((ring.reduce((s, p) => s + p[0], 0) / ring.length).toFixed(7));
      lat = parseFloat((ring.reduce((s, p) => s + p[1], 0) / ring.length).toFixed(7));
    }
  }

  return {
    lga_name:   attr.lga_name   || null,
    lga_code:   attr.lga_code   || null,
    state_code: attr.state_code || null,
    country:    attr.country    || null,
    ward_code:  attr.ward_code  || null,
    ward_name:  attr.ward_name  || null,
    latitude:   lat,
    longitude:  lon,
  };
}

// ── Fetch a page of Customer Layer records ────────────────────────────────────
async function fetchCustomerPage(offset, count, token) {
  const params = new URLSearchParams({
    where: '1=1',
    outFields: 'OBJECTID,building_id,lga_name',
    returnGeometry: 'false',
    resultOffset: String(offset),
    resultRecordCount: String(count),
    orderByFields: 'OBJECTID ASC',
    f: 'json',
    token,
  });
  const r = await httpsRequest(`${CUSTOMER_LAYER_URL}/query?${params.toString()}`);
  if (r.error) throw new Error(`Customer query error: ${JSON.stringify(r.error)}`);
  return r.features || [];
}

// ── Update a single Customer Layer point ─────────────────────────────────────
async function updateCustomerPoint(objectId, geo, token) {
  const attributes = {
    OBJECTID:   objectId,
    lga_name:   geo.lga_name   || null,
    lga_code:   geo.lga_code   || null,
    state_code: geo.state_code || null,
    country:    geo.country    || null,
    ward_code:  geo.ward_code  || null,
    ward_name:  geo.ward_name  || null,
  };

  const features = (geo.latitude != null && geo.longitude != null)
    ? [{ geometry: { x: geo.longitude, y: geo.latitude, spatialReference: { wkid: 4326 } }, attributes }]
    : [{ attributes }];

  const r = await post(`${CUSTOMER_LAYER_URL}/updateFeatures`, {
    features: JSON.stringify(features),
    f: 'json',
    token,
  });
  return r.updateResults && r.updateResults[0] && r.updateResults[0].success;
}

// ── Main backfill loop ────────────────────────────────────────────────────────
async function main() {
  let offset = START_AT;
  let totalProcessed = 0;
  let totalUpdated   = 0;
  let totalSkipped   = 0;  // already has lga_name
  let totalFailed    = 0;
  let totalNoPolygon = 0;

  const startTime = Date.now();

  while (true) {
    const token = await getToken();
    const features = await fetchCustomerPage(offset, BATCH, token);

    if (features.length === 0) {
      console.log(`[Backfill] No more records at offset=${offset}. Done.`);
      break;
    }

    console.log(`[Backfill] Processing offset=${offset} | count=${features.length}`);

    for (const feat of features) {
      const objectId       = feat.attributes && feat.attributes.OBJECTID;
      const arcgisBuildingId = feat.attributes && feat.attributes.building_id;
      const existingLga    = feat.attributes && feat.attributes.lga_name;

      if (!arcgisBuildingId) {
        console.warn(`  [SKIP] OBJECTID=${objectId}: no building_id`);
        totalSkipped++;
        continue;
      }

      // Skip if already enriched
      if (existingLga) {
        totalSkipped++;
        continue;
      }

      await sleep(DELAY_MS);
      const freshToken = await getToken();

      const geo = await fetchGeoFields(arcgisBuildingId, freshToken);
      if (!geo) {
        console.warn(`  [NO_POLYGON] OBJECTID=${objectId} building_id="${arcgisBuildingId}"`);
        totalNoPolygon++;
        continue;
      }

      if (DRY_RUN) {
        console.log(`  [DRY] OBJECTID=${objectId} building_id="${arcgisBuildingId}" lga="${geo.lga_name}" state="${geo.state_code}"`);
        totalUpdated++;
        continue;
      }

      await sleep(DELAY_MS);
      const freshToken2 = await getToken();
      const ok = await updateCustomerPoint(objectId, geo, freshToken2);

      if (ok) {
        totalUpdated++;
        if (totalUpdated % 50 === 0) {
          const elapsed = Math.round((Date.now() - startTime) / 1000);
          console.log(`  [PROGRESS] Updated ${totalUpdated} | Skipped ${totalSkipped} | No-polygon ${totalNoPolygon} | Failed ${totalFailed} | Elapsed ${elapsed}s`);
        }
      } else {
        console.warn(`  [FAIL] OBJECTID=${objectId} building_id="${arcgisBuildingId}"`);
        totalFailed++;
      }
    }

    offset += features.length;
    totalProcessed += features.length;

    // If fewer records returned than requested, we've reached the end
    if (features.length < BATCH) break;
  }

  const elapsed = Math.round((Date.now() - startTime) / 1000);
  console.log('\n[Backfill] ═══════════════════════════════════════════');
  console.log(`[Backfill] COMPLETE${DRY_RUN ? ' (DRY RUN)' : ''}`);
  console.log(`[Backfill] Total processed : ${totalProcessed}`);
  console.log(`[Backfill] Updated         : ${totalUpdated}`);
  console.log(`[Backfill] Already had LGA : ${totalSkipped}`);
  console.log(`[Backfill] No polygon found: ${totalNoPolygon}`);
  console.log(`[Backfill] Failed          : ${totalFailed}`);
  console.log(`[Backfill] Elapsed         : ${elapsed}s`);
  console.log('[Backfill] ═══════════════════════════════════════════');
}

main().catch(err => {
  console.error('[Backfill] Fatal error:', err.message);
  process.exit(1);
});
