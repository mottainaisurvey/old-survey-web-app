/**
 * arcgis_backfill.mjs
 * One-time backfill: write-back all buildings with syncedToArcGIS=false
 * (or arcgisObjectId=null) to the correct ArcGIS layers.
 *
 * Processes in batches of 20 to avoid rate limiting.
 * Updates syncedToArcGIS=true in MongoDB on success.
 *
 * Run once: node arcgis_backfill.mjs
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

const BATCH_SIZE = 20;
const DELAY_MS = 500; // between batches

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function httpsRequest(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({
      hostname: u.hostname,
      path: u.pathname + u.search,
      method: options.method || 'GET',
      headers: options.headers || {},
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

async function queryObjectId(layerUrl, where, token) {
  const params = new URLSearchParams({ where, returnIdsOnly: 'true', f: 'json', token });
  const r = await httpsRequest(`${layerUrl}/query?${params.toString()}`);
  if (r.error) return null;
  return r.objectIds && r.objectIds.length > 0 ? r.objectIds[0] : null;
}

async function updatePolygon(building, token) {
  if (!building.arcgisBuildingId) return { success: false, reason: 'no arcgisBuildingId' };
  const safeId = building.arcgisBuildingId.replace(/'/g, "''");
  const objectId = await queryObjectId(POLYGON_LAYER_URL, `building_id = '${safeId}'`, token);
  if (!objectId) return { success: false, reason: `polygon not found for building_id="${building.arcgisBuildingId}"` };

  const attributes = {
    OBJECTID: objectId,
    Validation: 'Enumerated',
    Validated_By: building.enumeratorName || building.contactPersonName || 'Property Enumeration',
    V_Date: building.enumeratedAt ? new Date(building.enumeratedAt).getTime() : Date.now(),
    flat_no: building.unitCode || '',
    house_name: building.propertyType || '',
    Description: 'Validated',
  };

  const r = await post(`${POLYGON_LAYER_URL}/updateFeatures`, {
    features: JSON.stringify([{ attributes }]),
    f: 'json',
    token,
  });

  const ok = r.updateResults && r.updateResults[0] && r.updateResults[0].success;
  return { success: ok, objectId, result: r.updateResults && r.updateResults[0] };
}

async function upsertCustomerPoint(building, token) {
  if (!building.arcgisBuildingId) return { success: false, reason: 'no arcgisBuildingId' };

  const unitCode = building.unitCode || '';
  const safeId = building.arcgisBuildingId.replace(/'/g, "''");
  const safeUnit = unitCode.replace(/'/g, "''");
  const where = unitCode ? `building_id = '${safeId}' AND flat_no = '${safeUnit}'` : `building_id = '${safeId}'`;
  const existingObjectId = await queryObjectId(CUSTOMER_LAYER_URL, where, token);

  const lat = parseFloat(building.gpsLatitude) || 0;
  const lon = parseFloat(building.gpsLongitude) || 0;

  // Parse customer name from contactPersonName if available
  const nameParts = (building.contactPersonName || '').trim().split(/\s+/);
  const firstName = nameParts[0] || '';
  const lastName = nameParts.slice(1).join(' ') || '';

  const attributes = {
    building_id: building.arcgisBuildingId,
    flat_no: unitCode,
    Lat: lat,
    Long: lon,
    first_name: firstName,
    last_name: lastName,
    cust_phone: building.contactPhoneNumber || '',
    customer_email: '',
    customer_type: building.propertyType || '',
    address: building.address || '',
    Source: building.enumeratorName || 'Property Enumeration',
  };

  let r;
  if (existingObjectId) {
    attributes.OBJECTID = existingObjectId;
    r = await post(`${CUSTOMER_LAYER_URL}/updateFeatures`, {
      features: JSON.stringify([{ geometry: { x: lon, y: lat, spatialReference: { wkid: 4326 } }, attributes }]),
      f: 'json', token,
    });
    const ok = r.updateResults && r.updateResults[0] && r.updateResults[0].success;
    return { success: ok, action: 'updated', objectId: existingObjectId };
  } else {
    r = await post(`${CUSTOMER_LAYER_URL}/addFeatures`, {
      features: JSON.stringify([{ geometry: { x: lon, y: lat, spatialReference: { wkid: 4326 } }, attributes }]),
      f: 'json', token,
    });
    const ok = r.addResults && r.addResults[0] && r.addResults[0].success;
    return { success: ok, action: 'added', objectId: r.addResults && r.addResults[0] && r.addResults[0].objectId };
  }
}

async function main() {
  console.log('=== ArcGIS Backfill — Property Enumeration Write-Back ===');
  console.log(`Started: ${new Date().toISOString()}`);

  const client = await MongoClient.connect(MONGODB_URI);
  const db = client.db();
  const col = db.collection('buildings');

  // Count pending buildings (those with arcgisBuildingId but not yet synced)
  const total = await col.countDocuments({
    arcgisBuildingId: { $exists: true, $ne: null, $ne: '' },
    $or: [{ syncedToArcGIS: false }, { syncedToArcGIS: { $exists: false } }]
  });
  console.log(`Total buildings to backfill: ${total}`);

  if (total === 0) {
    console.log('Nothing to backfill. Exiting.');
    await client.close();
    return;
  }

  let processed = 0;
  let polygonUpdated = 0;
  let polygonFailed = 0;
  let customerAdded = 0;
  let customerFailed = 0;
  let mongoUpdated = 0;

  const cursor = col.find({
    arcgisBuildingId: { $exists: true, $ne: null, $ne: '' },
    $or: [{ syncedToArcGIS: false }, { syncedToArcGIS: { $exists: false } }]
  });

  let batch = [];

  const processBatch = async (buildings) => {
    const token = await getToken();

    for (const building of buildings) {
      processed++;
      const label = `[${processed}/${total}] building_id="${building.arcgisBuildingId}" unit="${building.unitCode || '-'}"`;

      let polyOk = false;
      let custOk = false;

      try {
        const polyResult = await updatePolygon(building, token);
        polyOk = polyResult.success;
        if (polyOk) polygonUpdated++;
        else { polygonFailed++; console.warn(`  ${label} POLYGON: ${polyResult.reason || JSON.stringify(polyResult)}`); }
      } catch (e) {
        polygonFailed++;
        console.error(`  ${label} POLYGON ERROR: ${e.message}`);
      }

      try {
        const custResult = await upsertCustomerPoint(building, token);
        custOk = custResult.success;
        if (custOk) customerAdded++;
        else { customerFailed++; console.warn(`  ${label} CUSTOMER: ${custResult.reason || JSON.stringify(custResult)}`); }
      } catch (e) {
        customerFailed++;
        console.error(`  ${label} CUSTOMER ERROR: ${e.message}`);
      }

      // Mark synced in MongoDB if both succeeded
      if (polyOk && custOk) {
        await col.updateOne(
          { _id: building._id },
          { $set: { syncedToArcGIS: true, arcgisSyncedAt: new Date(), arcgisSyncError: null } }
        );
        mongoUpdated++;
        console.log(`  ✅ ${label} — polygon updated, customer point upserted, MongoDB marked synced`);
      } else {
        console.log(`  ⚠️  ${label} — polygon:${polyOk?'OK':'FAIL'} customer:${custOk?'OK':'FAIL'}`);
      }
    }
  };

  while (await cursor.hasNext()) {
    const doc = await cursor.next();
    batch.push(doc);
    if (batch.length >= BATCH_SIZE) {
      await processBatch(batch);
      batch = [];
      await sleep(DELAY_MS);
    }
  }
  if (batch.length > 0) await processBatch(batch);

  await client.close();

  console.log('\n=== Backfill Complete ===');
  console.log(`Total processed:       ${processed}`);
  console.log(`Polygon updated:       ${polygonUpdated}`);
  console.log(`Polygon failed:        ${polygonFailed}`);
  console.log(`Customer point added:  ${customerAdded}`);
  console.log(`Customer point failed: ${customerFailed}`);
  console.log(`MongoDB marked synced: ${mongoUpdated}`);
  console.log(`Finished: ${new Date().toISOString()}`);
}

main().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
