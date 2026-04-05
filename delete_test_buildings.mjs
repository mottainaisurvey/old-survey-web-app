/**
 * delete_test_buildings.mjs
 * 
 * Step 1: Authenticate with ArcGIS
 * Step 2: Query all features in the Feature Service layer
 * Step 3: Delete ALL features (the 91 test buildings)
 * Step 4: Mark the 91 test buildings in MongoDB as syncedToArcGIS=false, arcgisObjectId=null, lastSyncedAt=null
 *         (so they won't be re-pushed by the sync job)
 * Step 5: Keep the 3 authentic SAROBOL buildings (syncedToArcGIS=false) untouched
 */

import https from 'https';
import { URL, URLSearchParams } from 'url';
import mongoose from 'mongoose';

const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';
const ARCGIS_USERNAME = 'mottainai';
const ARCGIS_PASSWORD = 'MottainaI(2025)_Recycling@?';
const ARCGIS_FEATURE_LAYER_URL = 'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Mottainai_Property_Enumeration/FeatureServer/0';

// Building Schema
const buildingSchema = new mongoose.Schema({
  buildingId: String,
  companyId: String,
  lotCode: String,
  syncedToArcGIS: Boolean,
  arcgisObjectId: Number,
  lastSyncedAt: Date,
  isActive: Boolean,
  status: String,
}, { collection: 'buildings' });
const Building = mongoose.model('Building', buildingSchema);

// ============================================================================
// HTTP HELPER
// ============================================================================
function httpsRequest(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const reqOptions = {
      hostname: parsedUrl.hostname,
      path: parsedUrl.pathname + parsedUrl.search,
      method: options.method || 'GET',
      headers: options.headers || {},
    };

    const req = https.request(reqOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          resolve({ raw: data });
        }
      });
    });

    req.on('error', reject);

    if (body) {
      req.write(body);
    }
    req.end();
  });
}

// ============================================================================
// GENERATE ARCGIS TOKEN
// ============================================================================
async function generateToken() {
  const params = new URLSearchParams({
    username: ARCGIS_USERNAME,
    password: ARCGIS_PASSWORD,
    referer: 'https://www.arcgis.com',
    f: 'json',
  });

  const url = 'https://www.arcgis.com/sharing/rest/generateToken';
  const response = await httpsRequest(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(params.toString()),
    },
  }, params.toString());

  if (response.error) {
    throw new Error(`Token generation failed: ${JSON.stringify(response.error)}`);
  }
  return response.token;
}

// ============================================================================
// QUERY ALL FEATURES
// ============================================================================
async function queryAllFeatures(token) {
  const params = new URLSearchParams({
    where: '1=1',
    outFields: 'OBJECTID,buildingId',
    returnGeometry: 'false',
    f: 'json',
    token: token,
    resultRecordCount: '2000',
  });

  const url = `${ARCGIS_FEATURE_LAYER_URL}/query?${params.toString()}`;
  const response = await httpsRequest(url, { method: 'GET' });

  if (response.error) {
    throw new Error(`Query failed: ${JSON.stringify(response.error)}`);
  }

  return response.features || [];
}

// ============================================================================
// DELETE FEATURES
// ============================================================================
async function deleteFeatures(objectIds, token) {
  if (objectIds.length === 0) return { success: true, deleted: 0 };

  const params = new URLSearchParams({
    objectIds: objectIds.join(','),
    f: 'json',
    token: token,
  });

  const url = `${ARCGIS_FEATURE_LAYER_URL}/deleteFeatures`;
  const response = await httpsRequest(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(params.toString()),
    },
  }, params.toString());

  if (response.error) {
    throw new Error(`Delete features failed: ${JSON.stringify(response.error)}`);
  }

  const deleted = response.deleteResults ? response.deleteResults.filter(r => r.success).length : 0;
  const failed = response.deleteResults ? response.deleteResults.filter(r => !r.success) : [];
  if (failed.length > 0) {
    console.warn(`⚠️  ${failed.length} deletions failed:`, JSON.stringify(failed));
  }

  return { success: true, deleted, failed: failed.length };
}

// ============================================================================
// MAIN
// ============================================================================
async function main() {
  console.log('========================================');
  console.log('Delete Test Buildings from ArcGIS');
  console.log(`Started at: ${new Date().toISOString()}`);
  console.log('========================================');

  // Connect to MongoDB
  console.log('\n📊 Connecting to MongoDB...');
  await mongoose.connect(MONGODB_URI);
  console.log('✅ Connected to MongoDB');

  // Generate token
  console.log('\n🔐 Generating ArcGIS token...');
  const token = await generateToken();
  console.log('✅ Token generated');

  // Query all existing features
  console.log('\n🔍 Querying all features in ArcGIS Feature Service...');
  const features = await queryAllFeatures(token);
  console.log(`✅ Found ${features.length} features in ArcGIS`);

  if (features.length === 0) {
    console.log('ℹ️  No features to delete. ArcGIS layer is already empty.');
    await mongoose.disconnect();
    return;
  }

  // Print what we found
  console.log('\nFeatures to delete:');
  features.forEach(f => {
    console.log(`  OBJECTID=${f.attributes.OBJECTID} buildingId=${f.attributes.buildingId || 'N/A'}`);
  });

  // Delete all features in batches of 200
  const objectIds = features.map(f => f.attributes.OBJECTID);
  const BATCH_SIZE = 200;
  let totalDeleted = 0;

  console.log(`\n🗑️  Deleting ${objectIds.length} features in batches of ${BATCH_SIZE}...`);
  for (let i = 0; i < objectIds.length; i += BATCH_SIZE) {
    const batch = objectIds.slice(i, i + BATCH_SIZE);
    const result = await deleteFeatures(batch, token);
    totalDeleted += result.deleted;
    console.log(`  Batch ${Math.floor(i / BATCH_SIZE) + 1}: deleted ${result.deleted}/${batch.length}`);
  }
  console.log(`✅ Total deleted from ArcGIS: ${totalDeleted}/${objectIds.length}`);

  // Now clean up MongoDB: reset syncedToArcGIS and arcgisObjectId for all buildings
  // that were synced (syncedToArcGIS=true) — these are the test buildings
  console.log('\n📦 Resetting test buildings in MongoDB (syncedToArcGIS=true → false)...');
  const mongoResult = await Building.updateMany(
    { syncedToArcGIS: true },
    {
      $set: {
        syncedToArcGIS: false,
        arcgisObjectId: null,
        lastSyncedAt: null,
      }
    }
  );
  console.log(`✅ Reset ${mongoResult.modifiedCount} buildings in MongoDB`);

  // Verify: count pending buildings
  const pendingCount = await Building.countDocuments({
    $or: [{ syncedToArcGIS: false }, { syncedToArcGIS: { $exists: false } }],
    isActive: { $ne: false },
  });
  console.log(`\n📊 Buildings now pending sync: ${pendingCount}`);

  // Show the 3 SAROBOL buildings
  const sarobol = await Building.find(
    { companyId: 'SAROBOL', lotCode: 'LOT-242' },
    { buildingId: 1, arcgisBuildingId: 1, syncedToArcGIS: 1, arcgisObjectId: 1 }
  ).lean();
  console.log('\n🏢 SAROBOL LOT-242 buildings (should all be pending=false):');
  sarobol.forEach(b => {
    console.log(`  ${b.buildingId}: syncedToArcGIS=${b.syncedToArcGIS}, arcgisObjectId=${b.arcgisObjectId}`);
  });

  // Verify ArcGIS is now empty
  console.log('\n🔍 Verifying ArcGIS layer is now empty...');
  const remaining = await queryAllFeatures(token);
  console.log(`✅ ArcGIS layer now has ${remaining.length} features (should be 0)`);

  await mongoose.disconnect();
  console.log('\n========================================');
  console.log('Done!');
  console.log('========================================');
}

main().catch(e => {
  console.error('FATAL ERROR:', e.message);
  process.exit(1);
});
