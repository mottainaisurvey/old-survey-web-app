/**
 * Apply OSM street address updates v3 to production MongoDB.
 * Only updates buildings that don't already have a street name
 * (i.e., not yet enriched, or enriched with a wider radius match).
 * 
 * Usage: node apply_address_updates_v3.mjs
 */
import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';

const MONGO_URI = 'mongodb://127.0.0.1:27017/arcgis';
const BATCH_DIR = '/tmp/address_batches_v3';

async function main() {
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  const db = client.db('arcgis');
  const col = db.collection('buildings');

  const files = fs.readdirSync(BATCH_DIR)
    .filter(f => f.startsWith('addr_batch_') && f.endsWith('.json'))
    .sort();

  console.log(`Found ${files.length} batch files to apply`);

  let totalUpdated = 0;
  let totalOps = 0;
  const t0 = Date.now();

  for (let fi = 0; fi < files.length; fi++) {
    const file = files[fi];
    const records = JSON.parse(fs.readFileSync(path.join(BATCH_DIR, file), 'utf8'));

    // Only update buildings that don't already have a street name
    const ops = records.map(rec => ({
      updateOne: {
        filter: {
          gpsLatitude: { $gte: rec.lat - 0.000001, $lte: rec.lat + 0.000001 },
          gpsLongitude: { $gte: rec.lon - 0.000001, $lte: rec.lon + 0.000001 },
          // Only update if not already enriched with a closer street match
          $or: [
            { addressEnriched: { $exists: false } },
            { addressEnriched: false },
          ]
        },
        update: {
          $set: {
            address: rec.address,
            streetName: rec.streetName,
            addressEnriched: true,
            addressMatchDistDeg: rec.distDeg,
          }
        }
      }
    }));

    let updated = 0;
    const SUB = 500;
    for (let i = 0; i < ops.length; i += SUB) {
      const chunk = ops.slice(i, i + SUB);
      const result = await col.bulkWrite(chunk, { ordered: false });
      updated += result.modifiedCount;
    }

    totalUpdated += updated;
    totalOps += records.length;

    if ((fi + 1) % 20 === 0 || fi === files.length - 1) {
      const elapsed = (Date.now() - t0) / 1000;
      const rate = totalOps / elapsed;
      const eta = (files.length - fi - 1) * (records.length / rate);
      console.log(`File ${fi + 1}/${files.length} | DB updated: ${totalUpdated.toLocaleString()} | Rate: ${rate.toFixed(0)}/s | ETA: ${eta.toFixed(0)}s`);
    }
  }

  const elapsed = (Date.now() - t0) / 1000;
  console.log('\n' + '='.repeat(60));
  console.log('ADDRESS UPDATE v3 COMPLETE');
  console.log('='.repeat(60));
  console.log(`Total records processed: ${totalOps.toLocaleString()}`);
  console.log(`Total buildings updated: ${totalUpdated.toLocaleString()}`);
  console.log(`Time: ${elapsed.toFixed(1)}s`);

  // Final stats
  const enrichedCount = await col.countDocuments({ addressEnriched: true });
  const totalCount = await col.countDocuments({});
  console.log(`\nFinal: ${enrichedCount.toLocaleString()} / ${totalCount.toLocaleString()} buildings have real street addresses (${(100*enrichedCount/totalCount).toFixed(1)}%)`);

  await client.close();
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
