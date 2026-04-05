/**
 * Apply OSM street address updates to production MongoDB.
 * Reads JSON batch files and updates buildings by GPS coordinates.
 * 
 * Usage: node apply_address_updates.js
 */
const { MongoClient } = require('mongodb');
const fs = require('fs');
const path = require('path');

const MONGO_URI = 'mongodb://127.0.0.1:27017/arcgis';
const BATCH_DIR = '/home/ubuntu/abuja_work/output/address_batches';
const BATCH_SIZE_DB = 500; // bulk write batch size

async function main() {
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  const db = client.db('arcgis');
  const col = db.collection('buildings');

  // Get all batch files sorted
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

    // Build bulk write operations
    const ops = [];
    for (const rec of records) {
      ops.push({
        updateOne: {
          filter: {
            gpsLatitude: { $gte: rec.lat - 0.000001, $lte: rec.lat + 0.000001 },
            gpsLongitude: { $gte: rec.lon - 0.000001, $lte: rec.lon + 0.000001 }
          },
          update: {
            $set: {
              address: rec.address,
              streetName: rec.streetName,
              addressEnriched: true
            }
          }
        }
      });
    }

    // Execute in sub-batches
    let updated = 0;
    for (let i = 0; i < ops.length; i += BATCH_SIZE_DB) {
      const chunk = ops.slice(i, i + BATCH_SIZE_DB);
      const result = await col.bulkWrite(chunk, { ordered: false });
      updated += result.modifiedCount;
    }

    totalUpdated += updated;
    totalOps += records.length;

    if ((fi + 1) % 10 === 0 || fi === files.length - 1) {
      const elapsed = (Date.now() - t0) / 1000;
      const rate = totalOps / elapsed;
      const eta = (files.length - fi - 1) * (records.length / rate);
      console.log(`File ${fi + 1}/${files.length} | DB updated: ${totalUpdated.toLocaleString()} | Rate: ${rate.toFixed(0)}/s | ETA: ${eta.toFixed(0)}s`);
    }
  }

  const elapsed = (Date.now() - t0) / 1000;
  console.log('\n' + '='.repeat(60));
  console.log('ADDRESS UPDATE COMPLETE');
  console.log('='.repeat(60));
  console.log(`Total records processed: ${totalOps.toLocaleString()}`);
  console.log(`Total buildings updated: ${totalUpdated.toLocaleString()}`);
  console.log(`Time: ${elapsed.toFixed(1)}s`);

  // Sample check
  const sample = await col.find({ addressEnriched: true }).limit(5).toArray();
  console.log('\nSample enriched buildings:');
  for (const b of sample) {
    console.log(`  ${b.buildingId}: ${b.address}`);
  }

  await client.close();
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
