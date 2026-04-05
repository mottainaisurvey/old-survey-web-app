/**
 * verify_lot_id.mjs
 * Verifies that Lot_ID filter now returns records from the Customer Layer
 */
import fetch from 'node-fetch';

const TOKEN_URL    = 'https://www.arcgis.com/sharing/rest/generateToken';
const USERNAME     = 'mottainai';
const PASSWORD     = 'MottainaI(2025)_Recycling@?';
const CUSTOMER_URL = 'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Customer_Layer_gdb/FeatureServer/0';

async function post(url, params) {
  const body = new URLSearchParams(params);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  return res.json();
}

async function main() {
  const tr = await post(TOKEN_URL, {
    username: USERNAME, password: PASSWORD,
    client: 'referer', referer: 'https://upwork.kowope.xyz',
    expiration: 60, f: 'json',
  });
  const token = tr.token;

  // 1. Check total records with Lot_ID populated
  const totalWithLotId = await post(`${CUSTOMER_URL}/query`, {
    where: "Lot_ID IS NOT NULL AND Lot_ID <> ''",
    returnCountOnly: 'true',
    f: 'json', token,
  });
  console.log(`Total records with Lot_ID populated: ${totalWithLotId.count}`);

  // 2. Check distinct Lot_IDs (sample)
  const sample = await post(`${CUSTOMER_URL}/query`, {
    where: "Lot_ID IS NOT NULL",
    outFields: 'OBJECTID,building_id,Lot_ID,flat_no',
    returnGeometry: 'false',
    resultRecordCount: 5,
    f: 'json', token,
  });
  console.log('\nSample records with Lot_ID:');
  (sample.features || []).forEach(f => console.log(`  ${JSON.stringify(f.attributes)}`));

  // 3. Filter by LOT-006 equivalent — the Lot_ID values are numeric (e.g. "006" or "6")
  // Try both formats
  for (const lotFilter of ["'006'", "'6'", "'LOT-006'", "'LOT-6'"]) {
    const r = await post(`${CUSTOMER_URL}/query`, {
      where: `Lot_ID = ${lotFilter}`,
      returnCountOnly: 'true',
      f: 'json', token,
    });
    console.log(`  Filter Lot_ID = ${lotFilter}: ${r.count !== undefined ? r.count + ' records' : JSON.stringify(r.error || r)}`);
  }

  // 4. Show all distinct Lot_ID values (top 20)
  const allLots = await post(`${CUSTOMER_URL}/query`, {
    where: "Lot_ID IS NOT NULL",
    outFields: 'Lot_ID',
    returnDistinctValues: 'true',
    returnGeometry: 'false',
    resultRecordCount: 50,
    f: 'json', token,
  });
  const lotIds = [...new Set((allLots.features || []).map(f => f.attributes.Lot_ID))].sort();
  console.log(`\nDistinct Lot_ID values (${lotIds.length} found): ${lotIds.join(', ')}`);
}

main().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
