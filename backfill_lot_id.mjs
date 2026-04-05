/**
 * backfill_lot_id.mjs
 *
 * Backfills the Lot_ID field on all ArcGIS Customer Layer records.
 *
 * Strategy:
 * The building_id format is: "{FID} {ward_code} {Lot_ID}"
 * e.g. "1715 OYSISW12 414"  →  Lot_ID = "414"
 *
 * For each Customer Layer record where Lot_ID is null/empty,
 * extract Lot_ID from the last segment of building_id and update.
 *
 * Batch size: 200 per ArcGIS updateFeatures call
 */

import fetch from 'node-fetch';

const TOKEN_URL      = 'https://www.arcgis.com/sharing/rest/generateToken';
const USERNAME       = 'mottainai';
const PASSWORD       = 'MottainaI(2025)_Recycling@?';
const CUSTOMER_URL   = 'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Customer_Layer_gdb/FeatureServer/0';

const BATCH_SIZE = 200;
const PAGE_SIZE  = 1000;

async function post(url, params) {
  const body = new URLSearchParams(params);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  return res.json();
}

async function getToken() {
  const r = await post(TOKEN_URL, {
    username: USERNAME, password: PASSWORD,
    client: 'referer', referer: 'https://upwork.kowope.xyz',
    expiration: 120, f: 'json',
  });
  if (!r.token) throw new Error(`Token error: ${JSON.stringify(r)}`);
  return r.token;
}

/**
 * Extract Lot_ID from building_id string.
 * Format: "{FID} {ward_code} {Lot_ID}"
 * e.g. "1715 OYSISW12 414" → "414"
 */
function extractLotId(buildingId) {
  if (!buildingId || typeof buildingId !== 'string') return null;
  const parts = buildingId.trim().split(/\s+/);
  if (parts.length < 3) return null;
  return parts[parts.length - 1]; // last segment is Lot_ID
}

async function fetchAllFeatures(token) {
  const features = [];
  let offset = 0;
  while (true) {
    const r = await post(`${CUSTOMER_URL}/query`, {
      where: '1=1',
      outFields: 'OBJECTID,building_id,Lot_ID',
      returnGeometry: 'false',
      resultOffset: offset,
      resultRecordCount: PAGE_SIZE,
      f: 'json',
      token,
    });
    if (r.error) throw new Error(`Query error: ${JSON.stringify(r.error)}`);
    const batch = r.features || [];
    features.push(...batch);
    process.stdout.write(`\r  Fetched ${features.length} features...`);
    if (batch.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  console.log('');
  return features;
}

async function updateBatch(features, token) {
  let updated = 0, failed = 0;
  for (let i = 0; i < features.length; i += BATCH_SIZE) {
    const chunk = features.slice(i, i + BATCH_SIZE);
    const r = await post(`${CUSTOMER_URL}/updateFeatures`, {
      features: JSON.stringify(chunk.map(f => ({
        attributes: {
          OBJECTID: f.attributes.OBJECTID,
          Lot_ID: f.newLotId,
        },
      }))),
      f: 'json',
      token,
    });
    if (r.error) {
      console.error(`\n  Batch error: ${JSON.stringify(r.error)}`);
      failed += chunk.length;
    } else {
      const ok  = (r.updateResults || []).filter(x => x.success).length;
      const bad = (r.updateResults || []).filter(x => !x.success).length;
      updated += ok;
      failed  += bad;
    }
    process.stdout.write(`\r  Progress: ${Math.min(i + BATCH_SIZE, features.length)}/${features.length} | updated: ${updated} | failed: ${failed}`);
  }
  console.log('');
  return { updated, failed };
}

async function main() {
  console.log('=== Lot_ID Backfill (from building_id string) ===\n');

  console.log('1. Getting ArcGIS token...');
  const token = await getToken();
  console.log('   → Token OK\n');

  console.log('2. Fetching all Customer Layer features...');
  const allFeatures = await fetchAllFeatures(token);
  console.log(`   → ${allFeatures.length} total features\n`);

  console.log('3. Analysing which records need Lot_ID...');
  const toUpdate = [];
  let alreadySet = 0, noBuilding = 0, cantParse = 0;

  for (const f of allFeatures) {
    const existing = f.attributes.Lot_ID;
    if (existing && existing.toString().trim() !== '') {
      alreadySet++;
      continue;
    }
    const buildingId = f.attributes.building_id;
    if (!buildingId) { noBuilding++; continue; }
    const lotId = extractLotId(buildingId);
    if (!lotId) { cantParse++; continue; }
    f.newLotId = lotId;
    toUpdate.push(f);
  }

  console.log(`   → Already have Lot_ID:  ${alreadySet}`);
  console.log(`   → No building_id:        ${noBuilding}`);
  console.log(`   → Cannot parse Lot_ID:   ${cantParse}`);
  console.log(`   → Need updating:         ${toUpdate.length}\n`);

  if (toUpdate.length === 0) {
    console.log('Nothing to update.');
    return;
  }

  // Show a few examples
  console.log('   Sample mappings:');
  toUpdate.slice(0, 5).forEach(f =>
    console.log(`     building_id="${f.attributes.building_id}" → Lot_ID="${f.newLotId}"`)
  );
  console.log('');

  console.log(`4. Updating ${toUpdate.length} records in batches of ${BATCH_SIZE}...`);
  const { updated, failed } = await updateBatch(toUpdate, token);

  console.log('\n=== Backfill Complete ===');
  console.log(`  Total features:        ${allFeatures.length}`);
  console.log(`  Already had Lot_ID:    ${alreadySet}`);
  console.log(`  No building_id:        ${noBuilding}`);
  console.log(`  Cannot parse Lot_ID:   ${cantParse}`);
  console.log(`  Successfully updated:  ${updated}`);
  console.log(`  Failed:                ${failed}`);
}

main().catch(err => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
