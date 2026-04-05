/**
 * Apply Google Maps Places v2 enrichment to production MongoDB.
 * Replaces any existing place data with the new, more comprehensive dataset.
 * 
 * Usage: node apply_places_updates_v2.mjs
 */
import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';

const MONGO_URI = 'mongodb://127.0.0.1:27017/arcgis';
const BATCH_DIR = '/tmp/places_batches_v2';

async function main() {
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  const db = client.db('arcgis');
  const col = db.collection('buildings');

  const files = fs.readdirSync(BATCH_DIR)
    .filter(f => f.startsWith('places_batch_') && f.endsWith('.json'))
    .sort();

  console.log(`Found ${files.length} places v2 batch files`);

  let totalUpdated = 0;
  let totalOps = 0;
  const t0 = Date.now();

  for (let fi = 0; fi < files.length; fi++) {
    const file = files[fi];
    const records = JSON.parse(fs.readFileSync(path.join(BATCH_DIR, file), 'utf8'));

    const ops = records.map(rec => ({
      updateOne: {
        filter: {
          gpsLatitude: { $gte: rec.lat - 0.000001, $lte: rec.lat + 0.000001 },
          gpsLongitude: { $gte: rec.lon - 0.000001, $lte: rec.lon + 0.000001 }
        },
        update: {
          $set: {
            buildingName: rec.buildingName,
            placeType: rec.placeType,
            placeId: rec.placeId,
            placeRating: rec.rating,
            placeVicinity: rec.vicinity,
            placeEnriched: true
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
    console.log(`File ${fi + 1}/${files.length} | Updated: ${updated} | Total: ${totalUpdated.toLocaleString()}`);
  }

  const elapsed = (Date.now() - t0) / 1000;
  console.log('\n' + '='.repeat(60));
  console.log('PLACES UPDATE v2 COMPLETE');
  console.log('='.repeat(60));
  console.log(`Total records processed: ${totalOps.toLocaleString()}`);
  console.log(`Total buildings updated: ${totalUpdated.toLocaleString()}`);
  console.log(`Time: ${elapsed.toFixed(1)}s`);

  // Sample
  const sample = await col.find({ placeEnriched: true }).limit(8).toArray();
  console.log('\nSample place-enriched buildings:');
  for (const b of sample) {
    console.log(`  ${b.buildingId}: ${b.buildingName} (${b.placeType})`);
  }

  // Final comprehensive stats
  const addressEnrichedCount = await col.countDocuments({ addressEnriched: true });
  const placeEnrichedCount = await col.countDocuments({ placeEnriched: true });
  const bothEnrichedCount = await col.countDocuments({ addressEnriched: true, placeEnriched: true });
  const totalCount = await col.countDocuments({});

  console.log('\n' + '='.repeat(60));
  console.log('FINAL DATABASE STATS');
  console.log('='.repeat(60));
  console.log(`Total FCT buildings: ${totalCount.toLocaleString()}`);
  console.log(`OSM street address enriched: ${addressEnrichedCount.toLocaleString()} (${(100*addressEnrichedCount/totalCount).toFixed(1)}%)`);
  console.log(`Google Places name enriched: ${placeEnrichedCount.toLocaleString()} (${(100*placeEnrichedCount/totalCount).toFixed(1)}%)`);
  console.log(`Both address + name enriched: ${bothEnrichedCount.toLocaleString()} (${(100*bothEnrichedCount/totalCount).toFixed(1)}%)`);
  console.log(`Generic address only: ${(totalCount - addressEnrichedCount).toLocaleString()} (${(100*(totalCount-addressEnrichedCount)/totalCount).toFixed(1)}%)`);

  await client.close();
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
