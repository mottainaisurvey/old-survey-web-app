/**
 * Apply polygon geometry to production MongoDB buildings collection.
 * Matches each building by GPS centroid (gpsLatitude/gpsLongitude) and
 * stores the full GeoJSON Polygon + area in metres.
 *
 * Usage: node apply_polygon_updates.mjs
 */
import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';

const MONGO_URI = 'mongodb://127.0.0.1:27017/arcgis';
const BATCH_DIR = '/tmp/polygon_batches';

async function main() {
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  const db = client.db('arcgis');
  const col = db.collection('buildings');

  const files = fs.readdirSync(BATCH_DIR)
    .filter(f => f.startsWith('poly_batch_') && f.endsWith('.json'))
    .sort();

  console.log(`Found ${files.length} polygon batch files`);

  let totalUpdated = 0;
  let totalOps = 0;
  const t0 = Date.now();

  for (let fi = 0; fi < files.length; fi++) {
    const file = files[fi];
    const records = JSON.parse(fs.readFileSync(path.join(BATCH_DIR, file), 'utf8'));

    const ops = records.map(rec => ({
      updateOne: {
        filter: {
          gpsLatitude:  { $gte: rec.lat - 0.000005, $lte: rec.lat + 0.000005 },
          gpsLongitude: { $gte: rec.lon - 0.000005, $lte: rec.lon + 0.000005 },
        },
        update: {
          $set: {
            polygon: rec.polygon,
            areaInMeters: rec.areaInMeters,
            polygonEnriched: true,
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

    if ((fi + 1) % 50 === 0 || fi === files.length - 1) {
      const elapsed = (Date.now() - t0) / 1000;
      const rate = totalOps / elapsed;
      const eta = (files.length - fi - 1) * (records.length / rate);
      console.log(`File ${fi + 1}/${files.length} | DB updated: ${totalUpdated.toLocaleString()} | Rate: ${rate.toFixed(0)}/s | ETA: ${eta.toFixed(0)}s`);
    }
  }

  const elapsed = (Date.now() - t0) / 1000;
  console.log('\n' + '='.repeat(60));
  console.log('POLYGON UPDATE COMPLETE');
  console.log('='.repeat(60));
  console.log(`Total records processed: ${totalOps.toLocaleString()}`);
  console.log(`Total buildings updated: ${totalUpdated.toLocaleString()}`);
  console.log(`Time: ${elapsed.toFixed(1)}s`);

  // Sample
  const sample = await col.find({ polygonEnriched: true }).limit(3).toArray();
  console.log('\nSample polygon-enriched buildings:');
  for (const b of sample) {
    const ring = b.polygon?.coordinates?.[0] || [];
    console.log(`  ${b.buildingId}: area=${b.areaInMeters}m², vertices=${ring.length}, centroid=(${b.gpsLatitude},${b.gpsLongitude})`);
  }

  // Final stats
  const polyCount = await col.countDocuments({ polygonEnriched: true });
  const totalCount = await col.countDocuments({});
  console.log(`\nPolygon coverage: ${polyCount.toLocaleString()} / ${totalCount.toLocaleString()} (${(100*polyCount/totalCount).toFixed(1)}%)`);

  await client.close();
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
