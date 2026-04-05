/**
 * arcgis_sync.mjs — FIXED VERSION
 * 
 * Syncs buildings from MongoDB (arcgis database) to ArcGIS Feature Service.
 * 
 * KEY FIX: Processes buildings in batches of 200 instead of loading all
 * 1.4M records into RAM at once (which caused OOM crashes).
 * 
 * Logic:
 *   1. Get all existing OBJECTID→buildingId mappings from ArcGIS (paginated)
 *   2. Stream MongoDB buildings in batches of 200
 *   3. For each batch: determine which need to be added vs updated
 *   4. Push adds/updates to ArcGIS
 *   5. Mark synced buildings with syncedToArcGIS=true, arcgisObjectId, lastSyncedAt
 * 
 * Only processes buildings where syncedToArcGIS !== true (pending ones).
 * This keeps each run fast and memory-safe.
 */

import https from 'https';
import { URL, URLSearchParams } from 'url';
import mongoose from 'mongoose';

// ============================================================================
// CONFIGURATION
// ============================================================================
const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';
const ARCGIS_USERNAME = 'mottainai';
const ARCGIS_PASSWORD = 'MottainaI(2025)_Recycling@?';
const ARCGIS_FEATURE_LAYER_URL = 'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Mottainai_Property_Enumeration/FeatureServer/0';

const BATCH_SIZE = 200;         // buildings per MongoDB batch
const ARCGIS_BATCH_SIZE = 100;  // features per ArcGIS API call
const MAX_BATCHES_PER_RUN = 50; // safety cap: max 10,000 buildings per cron run

// ============================================================================
// MONGOOSE SCHEMA (minimal — only fields needed for sync)
// ============================================================================
const buildingSchema = new mongoose.Schema({
  buildingId:       String,
  address:          String,
  buildingName:     String,
  propertyType:     String,
  numberOfUnits:    Number,
  lotCode:          String,
  companyId:        String,
  enumeratorId:     String,
  enumeratedAt:     Date,
  gpsLatitude:      Number,
  gpsLongitude:     Number,
  photoUrls:        [String],
  linkedCustomers:  [String],
  linkedCustomerIds:[String],
  notes:            String,
  status:           String,
  isActive:         Boolean,
  arcgisBuildingId: String,
  arcgisObjectId:   Number,
  lastSyncedAt:     Date,
  syncedToArcGIS:   Boolean,
  unitCode:         String,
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
    if (body) req.write(body);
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
// QUERY EXISTING ARCGIS FEATURES (paginated to handle large datasets)
// ============================================================================
async function queryExistingFeatures(token) {
  const existingFeatures = {}; // buildingId → OBJECTID
  let offset = 0;
  const pageSize = 2000;

  while (true) {
    const params = new URLSearchParams({
      where: '1=1',
      outFields: 'OBJECTID,buildingId',
      returnGeometry: 'false',
      f: 'json',
      token: token,
      resultRecordCount: String(pageSize),
      resultOffset: String(offset),
    });

    const url = `${ARCGIS_FEATURE_LAYER_URL}/query?${params.toString()}`;
    const response = await httpsRequest(url, { method: 'GET' });

    if (response.error) {
      throw new Error(`Query failed: ${JSON.stringify(response.error)}`);
    }

    const features = response.features || [];
    features.forEach(feature => {
      if (feature.attributes && feature.attributes.buildingId) {
        existingFeatures[feature.attributes.buildingId] = feature.attributes.OBJECTID;
      }
    });

    if (features.length < pageSize) break; // last page
    offset += pageSize;
  }

  return existingFeatures;
}

// ============================================================================
// BUILD ARCGIS FEATURE FROM BUILDING RECORD
// ============================================================================
function buildFeature(building) {
  return {
    geometry: {
      x: building.gpsLongitude,
      y: building.gpsLatitude,
      spatialReference: { wkid: 4326 },
    },
    attributes: {
      buildingId:       building.buildingId || '',
      address:          building.address || '',
      buildingName:     building.buildingName || '',
      propertyType:     building.propertyType || '',
      numberOfUnits:    building.numberOfUnits || 1,
      lotCode:          building.lotCode || '',
      companyId:        building.companyId || '',
      enumeratorId:     String(building.enumeratorId || ''),
      enumeratedAt:     building.enumeratedAt ? building.enumeratedAt.getTime() : null,
      notes:            building.notes || '',
      arcgisBuildingId: building.arcgisBuildingId || '',
      unitCode:         building.unitCode || '',
    },
  };
}

// ============================================================================
// ADD FEATURES TO ARCGIS
// ============================================================================
async function addFeatures(features, token) {
  if (features.length === 0) return { added: 0, results: [] };

  const params = new URLSearchParams({
    features: JSON.stringify(features),
    f: 'json',
    token: token,
  });

  const url = `${ARCGIS_FEATURE_LAYER_URL}/addFeatures`;
  const response = await httpsRequest(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(params.toString()),
    },
  }, params.toString());

  if (response.error) {
    throw new Error(`Add features failed: ${JSON.stringify(response.error)}`);
  }

  return {
    added: response.addResults ? response.addResults.filter(r => r.success).length : 0,
    results: response.addResults || [],
  };
}

// ============================================================================
// UPDATE FEATURES IN ARCGIS
// ============================================================================
async function updateFeatures(features, token) {
  if (features.length === 0) return { updated: 0, results: [] };

  const params = new URLSearchParams({
    features: JSON.stringify(features),
    f: 'json',
    token: token,
  });

  const url = `${ARCGIS_FEATURE_LAYER_URL}/updateFeatures`;
  const response = await httpsRequest(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(params.toString()),
    },
  }, params.toString());

  if (response.error) {
    throw new Error(`Update features failed: ${JSON.stringify(response.error)}`);
  }

  return {
    updated: response.updateResults ? response.updateResults.filter(r => r.success).length : 0,
    results: response.updateResults || [],
  };
}

// ============================================================================
// MAIN SYNC FUNCTION
// ============================================================================
async function syncBuildings() {
  console.log('========================================');
  console.log('ArcGIS Sync - Property Enumeration (FIXED)');
  console.log(`Started at: ${new Date().toISOString()}`);
  console.log('========================================');

  try {
    // Connect to MongoDB
    console.log('📊 Connecting to MongoDB...');
    await mongoose.connect(MONGODB_URI);
    console.log('✅ Connected to MongoDB');

    // Generate ArcGIS token
    console.log('🔐 Generating ArcGIS token...');
    const token = await generateToken();
    console.log('✅ Token generated');

    // Query existing ArcGIS features (paginated — memory safe)
    console.log('🔍 Querying existing ArcGIS features...');
    const existingFeatures = await queryExistingFeatures(token);
    const existingCount = Object.keys(existingFeatures).length;
    console.log(`✅ Found ${existingCount} existing features in ArcGIS`);

    // Count pending buildings
    const pendingQuery = {
      $or: [{ syncedToArcGIS: false }, { syncedToArcGIS: { $exists: false } }],
      isActive: { $ne: false },
      status: { $ne: 'deleted' },
      gpsLatitude: { $exists: true, $ne: null },
      gpsLongitude: { $exists: true, $ne: null },
    };
    const pendingCount = await Building.countDocuments(pendingQuery);
    console.log(`📦 Pending buildings to sync: ${pendingCount}`);

    if (pendingCount === 0) {
      console.log('✅ Nothing to sync. All buildings are up to date.');
      await mongoose.disconnect();
      return;
    }

    // Process in batches
    let totalAdded = 0;
    let totalUpdated = 0;
    let totalErrors = 0;
    let batchNum = 0;
    let skip = 0;

    while (batchNum < MAX_BATCHES_PER_RUN) {
      // Fetch next batch of pending buildings
      const buildings = await Building.find(pendingQuery)
        .sort({ enumeratedAt: 1 })
        .skip(skip)
        .limit(BATCH_SIZE)
        .lean();

      if (buildings.length === 0) break;

      batchNum++;
      console.log(`\n--- Batch ${batchNum}: processing ${buildings.length} buildings (skip=${skip}) ---`);

      // Separate into adds and updates
      const toAdd = [];
      const toUpdate = [];
      const buildingsByFeature = {}; // featureIndex → building

      for (const building of buildings) {
        const feature = buildFeature(building);
        if (existingFeatures[building.buildingId] !== undefined) {
          // Already in ArcGIS — update it
          feature.attributes.OBJECTID = existingFeatures[building.buildingId];
          toUpdate.push({ feature, building });
        } else {
          // New — add it
          toAdd.push({ feature, building });
        }
      }

      // Process adds in sub-batches
      for (let i = 0; i < toAdd.length; i += ARCGIS_BATCH_SIZE) {
        const subBatch = toAdd.slice(i, i + ARCGIS_BATCH_SIZE);
        try {
          const result = await addFeatures(subBatch.map(x => x.feature), token);
          totalAdded += result.added;

          // Mark successfully added buildings as synced
          const bulkOps = [];
          result.results.forEach((r, idx) => {
            if (r.success && subBatch[idx]) {
              const building = subBatch[idx].building;
              bulkOps.push({
                updateOne: {
                  filter: { _id: building._id },
                  update: {
                    $set: {
                      syncedToArcGIS: true,
                      arcgisObjectId: r.objectId,
                      lastSyncedAt: new Date(),
                    }
                  }
                }
              });
              // Update local cache so future batches know this exists
              existingFeatures[building.buildingId] = r.objectId;
            } else if (!r.success) {
              totalErrors++;
              console.warn(`  ⚠️  Failed to add ${subBatch[idx]?.building?.buildingId}: ${JSON.stringify(r.error)}`);
            }
          });

          if (bulkOps.length > 0) {
            await Building.bulkWrite(bulkOps);
          }

          console.log(`  ➕ Added ${result.added}/${subBatch.length}`);
        } catch (err) {
          totalErrors += subBatch.length;
          console.error(`  ❌ Add batch failed: ${err.message}`);
        }
      }

      // Process updates in sub-batches
      for (let i = 0; i < toUpdate.length; i += ARCGIS_BATCH_SIZE) {
        const subBatch = toUpdate.slice(i, i + ARCGIS_BATCH_SIZE);
        try {
          const result = await updateFeatures(subBatch.map(x => x.feature), token);
          totalUpdated += result.updated;

          // Mark successfully updated buildings as synced
          const bulkOps = [];
          result.results.forEach((r, idx) => {
            if (r.success && subBatch[idx]) {
              const building = subBatch[idx].building;
              bulkOps.push({
                updateOne: {
                  filter: { _id: building._id },
                  update: {
                    $set: {
                      syncedToArcGIS: true,
                      arcgisObjectId: r.objectId,
                      lastSyncedAt: new Date(),
                    }
                  }
                }
              });
            } else if (!r.success) {
              totalErrors++;
              console.warn(`  ⚠️  Failed to update ${subBatch[idx]?.building?.buildingId}: ${JSON.stringify(r.error)}`);
            }
          });

          if (bulkOps.length > 0) {
            await Building.bulkWrite(bulkOps);
          }

          console.log(`  🔄 Updated ${result.updated}/${subBatch.length}`);
        } catch (err) {
          totalErrors += subBatch.length;
          console.error(`  ❌ Update batch failed: ${err.message}`);
        }
      }

      skip += BATCH_SIZE;

      // Small delay to avoid overwhelming ArcGIS API
      await new Promise(resolve => setTimeout(resolve, 200));
    }

    // Final summary
    console.log('\n========================================');
    console.log('Sync Complete');
    console.log(`  Added:   ${totalAdded}`);
    console.log(`  Updated: ${totalUpdated}`);
    console.log(`  Errors:  ${totalErrors}`);
    console.log(`  Batches: ${batchNum}`);
    console.log(`Finished at: ${new Date().toISOString()}`);
    console.log('========================================');

    await mongoose.disconnect();

  } catch (err) {
    console.error('❌ SYNC FAILED:', err.message);
    try { await mongoose.disconnect(); } catch (_) {}
    process.exit(1);
  }
}

syncBuildings();
