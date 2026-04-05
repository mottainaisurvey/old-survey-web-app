/**
 * clear_arcgis_layer.mjs
 * Deletes ALL features from Mottainai_Property_Enumeration layer in batches.
 */
import https from 'https';
import { URL, URLSearchParams } from 'url';

const ARCGIS_USERNAME = 'mottainai';
const ARCGIS_PASSWORD = 'MottainaI(2025)_Recycling@?';
const ARCGIS_FEATURE_LAYER_URL = 'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Mottainai_Property_Enumeration/FeatureServer/0';

function httpsRequest(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const req = https.request({
      hostname: parsedUrl.hostname,
      path: parsedUrl.pathname + parsedUrl.search,
      method: options.method || 'GET',
      headers: options.headers || {},
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch(e) { resolve({ raw: data }); } });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function generateToken() {
  const params = new URLSearchParams({
    username: ARCGIS_USERNAME, password: ARCGIS_PASSWORD,
    referer: 'https://www.arcgis.com', f: 'json',
  });
  const r = await httpsRequest('https://www.arcgis.com/sharing/rest/generateToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(params.toString()) },
  }, params.toString());
  if (r.error) throw new Error(`Token failed: ${JSON.stringify(r.error)}`);
  return r.token;
}

async function getCount(token) {
  const p = new URLSearchParams({ where: '1=1', returnCountOnly: 'true', f: 'json', token });
  const r = await httpsRequest(`${ARCGIS_FEATURE_LAYER_URL}/query?${p.toString()}`, { method: 'GET' });
  return r.count || 0;
}

async function getObjectIds(token, offset, limit) {
  const p = new URLSearchParams({
    where: '1=1', returnIdsOnly: 'true', f: 'json', token,
    resultRecordCount: String(limit), resultOffset: String(offset),
  });
  const r = await httpsRequest(`${ARCGIS_FEATURE_LAYER_URL}/query?${p.toString()}`, { method: 'GET' });
  return r.objectIds || [];
}

async function deleteFeatures(objectIds, token) {
  if (objectIds.length === 0) return 0;
  const params = new URLSearchParams({ objectIds: objectIds.join(','), f: 'json', token });
  const r = await httpsRequest(`${ARCGIS_FEATURE_LAYER_URL}/deleteFeatures`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(params.toString()) },
  }, params.toString());
  if (r.error) throw new Error(`Delete failed: ${JSON.stringify(r.error)}`);
  return r.deleteResults ? r.deleteResults.filter(x => x.success).length : 0;
}

async function main() {
  console.log('=== Clearing Mottainai_Property_Enumeration Layer ===');
  const token = await generateToken();
  console.log('Token: OK');

  let total = await getCount(token);
  console.log(`Total features to delete: ${total}`);

  let totalDeleted = 0;
  const BATCH = 500;

  while (total > 0) {
    // Get a batch of object IDs
    const ids = await getObjectIds(token, 0, BATCH);
    if (ids.length === 0) break;

    const deleted = await deleteFeatures(ids, token);
    totalDeleted += deleted;
    total -= deleted;
    console.log(`  Deleted ${deleted}/${ids.length} — remaining: ${total}`);

    // Small delay
    await new Promise(r => setTimeout(r, 300));
  }

  const remaining = await getCount(token);
  console.log(`\nDone. Total deleted: ${totalDeleted}. Remaining in layer: ${remaining}`);
}

main().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
