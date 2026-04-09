/**
 * cleanup_correct.mjs
 * Keeps ONLY the 3 authentic SAROBOL buildings enumerated today (Mar 25, 2026):
 *   SAROBOLLOT-242003, SAROBOLLOT-242004, SAROBOLLOT-242005
 *   (arcgisBuildingId = "89611 LASKSE05 242")
 *
 * Deletes from ArcGIS:
 *   - Customer points for all other building IDs
 *   - Resets polygon enumeration fields for all other building IDs
 *
 * Resets MongoDB syncedToArcGIS=false for all other buildings.
 * Also hard-deletes test MongoDB building records (non-SAROBOL-today).
 */

import { MongoClient, ObjectId } from 'mongodb';
import https from 'https';
import { URL, URLSearchParams } from 'url';

const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';
const ARCGIS_USERNAME = 'mottainai';
const ARCGIS_PASSWORD = 'MottainaI(2025)_Recycling@?';
const TOKEN_URL = 'https://www.arcgis.com/sharing/rest/generateToken';
const POLYGON_LAYER_URL = 'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Nigeria_Building_Footprints/FeatureServer/0';
const CUSTOMER_LAYER_URL = 'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Customer_Layer_gdb/FeatureServer/0';

// The 3 MongoDB building IDs to KEEP
const KEEP_BUILDING_IDS = ['SAROBOLLOT-242003', 'SAROBOLLOT-242004', 'SAROBOLLOT-242005'];
// Their shared ArcGIS polygon ID
const KEEP_ARCGIS_ID = '89611 LASKSE05 242';

function httpsRequest(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({
      hostname: u.hostname, path: u.pathname + u.search,
      method: options.method || 'GET', headers: options.headers || {},
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch { resolve({ raw: data }); } });
    });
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

let _token = null;
let _tokenExpiry = 0;
async function getToken() {
  if (_token && Date.now() < _tokenExpiry) return _token;
  const r = await post(TOKEN_URL, { username: ARCGIS_USERNAME, password: ARCGIS_PASSWORD, referer: 'https://www.arcgis.com', f: 'json' });
  if (!r.token) throw new Error(`Token error: ${JSON.stringify(r)}`);
  _token = r.token;
  _tokenExpiry = Date.now() + 50 * 60 * 1000;
  return _token;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function deleteInBatches(layerUrl, objectIds, token, layerName) {
  if (objectIds.length === 0) { console.log(`  ${layerName}: nothing to delete`); return 0; }
  const BATCH = 200;
  let deleted = 0;
  for (let i = 0; i < objectIds.length; i += BATCH) {
    const batch = objectIds.slice(i, i + BATCH);
    let attempts = 0;
    while (attempts < 3) {
      try {
        const r = await post(`${layerUrl}/deleteFeatures`, { objectIds: batch.join(','), f: 'json', token });
        if (r.deleteResults) {
          deleted += r.deleteResults.filter(x => x.success).length;
          break;
        } else if (r.raw && r.raw.includes('503')) {
          attempts++;
          await sleep(2000);
        } else {
          break;
        }
      } catch (e) {
        attempts++;
        await sleep(2000);
      }
    }
    if ((Math.floor(i/BATCH)+1) % 20 === 0) {
      console.log(`  ${layerName}: deleted ${deleted} so far (batch ${Math.floor(i/BATCH)+1})`);
    }
  }
  return deleted;
}

async function main() {
  console.log('=== Correct Cleanup: Keep Only SAROBOLLOT-242003/004/005 ===');
  console.log(`Keeping: ${KEEP_BUILDING_IDS.join(', ')}`);
  console.log(`ArcGIS polygon ID to keep: "${KEEP_ARCGIS_ID}"`);
  console.log(`Started: ${new Date().toISOString()}\n`);

  const client = await MongoClient.connect(MONGODB_URI);
  const db = client.db();
  const col = db.collection('buildings');

  // ── Step 1: Get all synced building IDs from MongoDB (excluding the 3 to keep) ──
  console.log('Step 1: Finding all test buildings in MongoDB...');
  const allSynced = await col.find({
    syncedToArcGIS: true,
    buildingId: { $nin: KEEP_BUILDING_IDS }
  }).project({ _id: 1, buildingId: 1, arcgisBuildingId: 1 }).toArray();

  const testArcgisIds = [...new Set(
    allSynced
      .map(b => b.arcgisBuildingId)
      .filter(id => id && id !== KEEP_ARCGIS_ID)
  )];

  console.log(`  Test buildings in MongoDB: ${allSynced.length}`);
  console.log(`  Unique test ArcGIS IDs to clean: ${testArcgisIds.length}\n`);

  const token = await getToken();
  console.log('Token acquired ✓\n');

  // ── Step 2: Delete all test customer points from Customer_Layer_gdb ──
  console.log('Step 2: Deleting test customer points from Customer_Layer_gdb...');
  const safeKeep = KEEP_ARCGIS_ID.replace(/'/g, "''");
  const custWhere = `building_id IS NOT NULL AND building_id <> '' AND building_id <> '${safeKeep}'`;
  const custParams = new URLSearchParams({ where: custWhere, returnIdsOnly: 'true', f: 'json', token });
  const custQuery = await httpsRequest(`${CUSTOMER_LAYER_URL}/query?${custParams.toString()}`);
  const custObjectIds = custQuery.objectIds || [];
  console.log(`  Found ${custObjectIds.length} test customer points to delete`);
  const custDeleted = await deleteInBatches(CUSTOMER_LAYER_URL, custObjectIds, token, 'Customer_Layer_gdb');
  console.log(`  ✅ Customer points deleted: ${custDeleted}\n`);

  // ── Step 3: Reset polygon fields for all test ArcGIS building IDs ──
  console.log('Step 3: Resetting polygon enumeration fields for test buildings...');
  let polyReset = 0;
  for (const arcgisId of testArcgisIds) {
    try {
      const safeId = arcgisId.replace(/'/g, "''");
      const qParams = new URLSearchParams({ where: `building_id = '${safeId}'`, returnIdsOnly: 'true', f: 'json', token });
      const qResult = await httpsRequest(`${POLYGON_LAYER_URL}/query?${qParams.toString()}`);
      if (qResult.objectIds && qResult.objectIds.length > 0) {
        for (const oid of qResult.objectIds) {
          await post(`${POLYGON_LAYER_URL}/updateFeatures`, {
            features: JSON.stringify([{ attributes: { OBJECTID: oid, Validation: null, Validated_By: null, V_Date: null, flat_no: null, house_name: null, Description: null } }]),
            f: 'json', token,
          });
          polyReset++;
        }
      }
    } catch (e) {
      console.warn(`  Polygon reset failed for "${arcgisId}": ${e.message}`);
    }
  }
  console.log(`  ✅ Polygon fields reset: ${polyReset}\n`);

  // ── Step 4: Reset MongoDB syncedToArcGIS for all test buildings ──
  console.log('Step 4: Resetting MongoDB syncedToArcGIS for test buildings...');
  const mongoReset = await col.updateMany(
    { syncedToArcGIS: true, buildingId: { $nin: KEEP_BUILDING_IDS } },
    { $set: { syncedToArcGIS: false, arcgisSyncedAt: null, arcgisSyncError: 'Reset: test cleanup Mar 25 2026' } }
  );
  console.log(`  ✅ MongoDB records reset: ${mongoReset.modifiedCount}\n`);

  // ── Step 5: Hard-delete test-only MongoDB building records ──
  console.log('Step 5: Deleting test MongoDB building records...');
  const delResult = await col.deleteMany({
    buildingId: { $nin: KEEP_BUILDING_IDS },
    $or: [
      { buildingId: /^URBAN-SPIRIT/ },
      { buildingId: /^MOTTAINAI/ },
      { buildingId: /^SAROBOLLOT-242001$/ },
      { buildingId: /^SAROBOLLOT-242002$/ },
      { buildingId: /^ARCGIS-NEW-/ },
      { buildingId: /^TEST-/ },
    ]
  });
  console.log(`  ✅ Test MongoDB records deleted: ${delResult.deletedCount}\n`);

  // ── Step 6: Verify the 3 SAROBOL buildings are still intact ──
  console.log('Step 6: Verifying the 3 SAROBOL buildings are intact...');
  for (const bid of KEEP_BUILDING_IDS) {
    const b = await col.findOne({ buildingId: bid });
    if (b) {
      console.log(`  ✅ ${bid}: syncedToArcGIS=${b.syncedToArcGIS}, arcgisBuildingId="${b.arcgisBuildingId}"`);
    } else {
      console.log(`  ⚠️  ${bid}: NOT FOUND in MongoDB`);
    }
  }

  await client.close();

  console.log('\n=== Cleanup Complete ===');
  console.log(`Customer points deleted:    ${custDeleted}`);
  console.log(`Polygon fields reset:       ${polyReset}`);
  console.log(`MongoDB records reset:      ${mongoReset.modifiedCount}`);
  console.log(`MongoDB test records deleted: ${delResult.deletedCount}`);
  console.log(`Kept intact: ${KEEP_BUILDING_IDS.join(', ')}`);
  console.log(`Finished: ${new Date().toISOString()}`);
}

main().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
