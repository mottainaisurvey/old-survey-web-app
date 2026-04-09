/**
 * check_polygon_schema.mjs
 * Queries the Footprint Polygon Layer schema and a sample record
 * to find the lot_id / lot_code field name
 */
import fetch from 'node-fetch';

const TOKEN_URL = 'https://www.arcgis.com/sharing/rest/generateToken';
const USERNAME  = 'mottainai';
const PASSWORD  = 'MottainaI(2025)_Recycling@?';
const POLYGON_URL = 'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Nigeria_Building_Footprints/FeatureServer/0';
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
  // Get token
  const tr = await post(TOKEN_URL, {
    username: USERNAME, password: PASSWORD,
    client: 'referer', referer: 'https://upwork.kowope.xyz',
    expiration: 60, f: 'json',
  });
  const token = tr.token;
  console.log('Token:', token ? 'OK' : 'FAILED');

  // Get Polygon Layer fields
  const schemaRes = await fetch(`${POLYGON_URL}?f=json&token=${token}`);
  const schema = await schemaRes.json();
  console.log('\n=== Polygon Layer Fields (lot/ward/zone/state related) ===');
  (schema.fields || [])
    .filter(f => /lot|ward|zone|state|lga|area|code|id/i.test(f.name))
    .forEach(f => console.log(`  ${f.name} (${f.type}) alias: ${f.alias}`));

  // Get a sample polygon record
  const samplePoly = await post(`${POLYGON_URL}/query`, {
    where: 'lot_id IS NOT NULL',
    outFields: '*',
    returnGeometry: 'false',
    resultRecordCount: 1,
    f: 'json',
    token,
  });
  if (samplePoly.features && samplePoly.features[0]) {
    console.log('\n=== Sample Polygon Record Attributes ===');
    console.log(JSON.stringify(samplePoly.features[0].attributes, null, 2));
  } else {
    console.log('\nNo polygon with lot_id found, trying first record...');
    const first = await post(`${POLYGON_URL}/query`, {
      where: '1=1',
      outFields: '*',
      returnGeometry: 'false',
      resultRecordCount: 1,
      f: 'json',
      token,
    });
    if (first.features && first.features[0]) {
      console.log(JSON.stringify(first.features[0].attributes, null, 2));
    }
  }

  // Get Customer Layer fields
  const custSchema = await fetch(`${CUSTOMER_URL}?f=json&token=${token}`);
  const custSchemaJson = await custSchema.json();
  console.log('\n=== Customer Layer Fields (lot/building/id related) ===');
  (custSchemaJson.fields || [])
    .filter(f => /lot|building|id|flat|zone|ward/i.test(f.name))
    .forEach(f => console.log(`  ${f.name} (${f.type}) alias: ${f.alias}`));

  // Sample Customer Layer record
  const sampleCust = await post(`${CUSTOMER_URL}/query`, {
    where: '1=1',
    outFields: 'OBJECTID,building_id,Lot_ID,flat_no',
    returnGeometry: 'false',
    resultRecordCount: 3,
    f: 'json',
    token,
  });
  console.log('\n=== Sample Customer Layer Records ===');
  (sampleCust.features || []).forEach(f => console.log(JSON.stringify(f.attributes)));
}

main().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
