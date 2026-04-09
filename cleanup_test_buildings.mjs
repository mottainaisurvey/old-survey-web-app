/**
 * cleanup_test_buildings.mjs
 * Deletes all test buildings from ArcGIS polygon layer, customer point layer,
 * and resets MongoDB syncedToArcGIS — EXCEPT the 3 authentic SAROBOL buildings
 * enumerated today (building_id = "89611 LASKSE05 242").
 */

import { MongoClient } from 'mongodb';
import https from 'https';
import { URL, URLSearchParams } from 'url';

const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';
const ARCGIS_USERNAME = 'mottainai';
const ARCGIS_PASSWORD = 'MottainaI(2025)_Recycling@?';
const TOKEN_URL = 'https://www.arcgis.com/sharing/rest/generateToken';
const POLYGON_LAYER_URL = 'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Nigeria_Building_Footprints/FeatureServer/0';
const CUSTOMER_LAYER_URL = 'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Customer_Layer_gdb/FeatureServer/0';

// The ONLY authentic building to keep
const KEEP_BUILDING_ID = '89611 LASKSE05 242';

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

async function queryAllSyncedObjectIds(layerUrl, excludeBuildingId, token) {
  // Get all features that have been written by the write-back (have Validation="Enumerated" or building_id set)
  // but exclude the ones we want to keep
  const safeKeep = excludeBuildingId.replace(/'/g, "''");
  const where = `building_id IS NOT NULL AND building_id <> '' AND building_id <> '${safeKeep}'`;
  const params = new URLSearchParams({ where, returnIdsOnly: 'true', f: 'json', token });
  const r = await httpsRequest(`${layerUrl}/query?${params.toString()}`);
  if (r.error) throw new Error(`Query error: ${JSON.stringify(r.error)}`);
  return r.objectIds || [];
}

async function queryAllCustomerPointIds(layerUrl, excludeBuildingId, token) {
  const safeKeep = excludeBuildingId.replace(/'/g, "''");
  const where = `building_id IS NOT NULL AND building_id <> '' AND building_id <> '${safeKeep}'`;
  const params = new URLSearchParams({ where, returnIdsOnly: 'true', f: 'json', token });
  const r = await httpsRequest(`${layerUrl}/query?${params.toString()}`);
  if (r.error) throw new Error(`Query error: ${JSON.stringify(r.error)}`);
  return r.objectIds || [];
}

async function deleteInBatches(layerUrl, objectIds, token, layerName) {
  if (objectIds.length === 0) {
    console.log(`  ${layerName}: nothing to delete`);
    return 0;
  }
  const BATCH = 100;
  let deleted = 0;
  for (let i = 0; i < objectIds.length; i += BATCH) {
    const batch = objectIds.slice(i, i + BATCH);
    const r = await post(`${layerUrl}/deleteFeatures`, {
      objectIds: batch.join(','),
      f: 'json',
      token,
    });
    if (r.deleteResults) {
      const ok = r.deleteResults.filter(x => x.success).length;
      deleted += ok;
      console.log(`  ${layerName}: deleted batch ${Math.floor(i/BATCH)+1} — ${ok}/${batch.length} OK`);
    } else {
      console.warn(`  ${layerName}: unexpected response: ${JSON.stringify(r)}`);
    }
  }
  return deleted;
}

async function resetPolygonFields(polygonLayerUrl, buildingId, token) {
  // Reset the Validation fields on the polygon back to empty/null
  // so it no longer shows as "Enumerated" in ArcGIS
  const safeId = buildingId.replace(/'/g, "''");
  const params = new URLSearchParams({
    where: `building_id = '${safeId}'`,
    returnIdsOnly: 'true', f: 'json', token
  });
  const r = await httpsRequest(`${polygonLayerUrl}/query?${params.toString()}`);
  if (!r.objectIds || r.objectIds.length === 0) return;
  
  for (const objectId of r.objectIds) {
    await post(`${polygonLayerUrl}/updateFeatures`, {
      features: JSON.stringify([{
        attributes: {
          OBJECTID: objectId,
          Validation: null,
          Validated_By: null,
          V_Date: null,
          flat_no: null,
          house_name: null,
          Description: null,
        }
      }]),
      f: 'json', token,
    });
  }
}

async function main() {
  console.log('=== Cleanup: Delete All Test Buildings from ArcGIS ===');
  console.log(`Keeping ONLY: "${KEEP_BUILDING_ID}"`);
  console.log(`Started: ${new Date().toISOString()}\n`);

  const token = await getToken();
  console.log('Token acquired ✓\n');

  // ── 1. Reset polygon fields for all test buildings (not delete the polygon itself — just clear the enumeration fields) ──
  console.log('Step 1: Resetting polygon enumeration fields for all test buildings...');
  
  // Get all building_ids that were synced (excluding the keep one)
  const client = await MongoClient.connect(MONGODB_URI);
  const db = client.db();
  const col = db.collection('buildings');
  
  const testBuildings = await col.find({
    arcgisBuildingId: { $exists: true, $ne: null, $ne: '' },
    syncedToArcGIS: true,
    arcgisBuildingId: { $ne: KEEP_BUILDING_ID }
  }).project({ arcgisBuildingId: 1, _id: 1 }).toArray();
  
  console.log(`  Found ${testBuildings.length} test buildings to clean up in MongoDB`);
  
  // Get unique building IDs
  const uniqueTestIds = [...new Set(testBuildings.map(b => b.arcgisBuildingId).filter(Boolean))];
  console.log(`  Unique ArcGIS building IDs to reset: ${uniqueTestIds.length}`);
  
  let polygonResetCount = 0;
  for (const buildingId of uniqueTestIds) {
    try {
      await resetPolygonFields(POLYGON_LAYER_URL, buildingId, token);
      polygonResetCount++;
      if (polygonResetCount % 10 === 0) console.log(`  Polygons reset: ${polygonResetCount}/${uniqueTestIds.length}`);
    } catch (e) {
      console.warn(`  Failed to reset polygon for "${buildingId}": ${e.message}`);
    }
  }
  console.log(`  ✅ Polygon fields reset: ${polygonResetCount}/${uniqueTestIds.length}\n`);

  // ── 2. Delete all test customer points from Customer_Layer_gdb ──
  console.log('Step 2: Deleting test customer points from Customer_Layer_gdb...');
  const custObjectIds = await queryAllCustomerPointIds(CUSTOMER_LAYER_URL, KEEP_BUILDING_ID, token);
  console.log(`  Found ${custObjectIds.length} test customer points to delete`);
  const custDeleted = await deleteInBatches(CUSTOMER_LAYER_URL, custObjectIds, token, 'Customer_Layer_gdb');
  console.log(`  ✅ Customer points deleted: ${custDeleted}\n`);

  // ── 3. Reset MongoDB syncedToArcGIS for all test buildings ──
  console.log('Step 3: Resetting MongoDB syncedToArcGIS for all test buildings...');
  const mongoResult = await col.updateMany(
    {
      arcgisBuildingId: { $exists: true, $ne: null, $ne: '' },
      syncedToArcGIS: true,
      arcgisBuildingId: { $ne: KEEP_BUILDING_ID }
    },
    {
      $set: { syncedToArcGIS: false, arcgisSyncedAt: null, arcgisSyncError: 'Reset: test data cleanup Mar 25 2026' }
    }
  );
  console.log(`  ✅ MongoDB records reset: ${mongoResult.modifiedCount}\n`);

  // ── 4. Also delete any buildings in MongoDB that are pure test records (ARCGIS-NEW-*, etc.) ──
  console.log('Step 4: Checking for test-only MongoDB building records...');
  const testOnlyBuildings = await col.find({
    $or: [
      { arcgisBuildingId: /^ARCGIS-NEW-/ },
      { buildingId: /^TEST-/ },
      { arcgisBuildingId: 'null' }
    ]
  }).project({ _id: 1, arcgisBuildingId: 1, buildingId: 1 }).toArray();
  
  if (testOnlyBuildings.length > 0) {
    console.log(`  Found ${testOnlyBuildings.length} test-only records to delete from MongoDB`);
    const ids = testOnlyBuildings.map(b => b._id);
    const delResult = await col.deleteMany({ _id: { $in: ids } });
    console.log(`  ✅ Test-only MongoDB records deleted: ${delResult.deletedCount}`);
  } else {
    console.log('  No test-only records found');
  }

  await client.close();

  console.log('\n=== Cleanup Complete ===');
  console.log(`Polygon fields reset (test buildings): ${polygonResetCount}`);
  console.log(`Customer points deleted:               ${custDeleted}`);
  console.log(`MongoDB records reset to pending:      ${mongoResult.modifiedCount}`);
  console.log(`Kept intact: "${KEEP_BUILDING_ID}" (3 units)`);
  console.log(`Finished: ${new Date().toISOString()}`);
}

main().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
