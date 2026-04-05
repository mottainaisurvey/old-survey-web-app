/**
 * FCT Abuja Buildings Import - Run 2
 * Reads batch JSON files from /tmp/import_batches_r2 and inserts into MongoDB arcgis.buildings
 * Skips buildings that already exist (by buildingId unique index)
 */
import mongoose from 'mongoose';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const BATCH_DIR = '/tmp/import_batches_r2';
const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';
const BATCH_SIZE_INSERT = 500;

console.log('='.repeat(60));
console.log('FCT ABUJA BUILDINGS IMPORT - RUN 2');
console.log('='.repeat(60));
console.log('MongoDB:', MONGODB_URI);
console.log('Batch dir:', BATCH_DIR);

await mongoose.connect(MONGODB_URI);
const db = mongoose.connection.db;
const buildings = db.collection('buildings');

// Ensure indexes exist
await buildings.createIndex({ buildingId: 1 }, { unique: true, background: true });
await buildings.createIndex({ companyId: 1, lotCode: 1 }, { background: true });
await buildings.createIndex({ gpsLatitude: 1, gpsLongitude: 1 }, { background: true });
console.log('Indexes ensured.');

const batchFiles = readdirSync(BATCH_DIR)
  .filter(f => f.endsWith('.json'))
  .sort()
  .map(f => join(BATCH_DIR, f));

console.log(`Found ${batchFiles.length} batch files to process.`);
console.log();

let totalInserted = 0;
let totalSkipped = 0;
let totalErrors = 0;
const startTime = Date.now();

for (let i = 0; i < batchFiles.length; i++) {
  const batchFile = batchFiles[i];
  let records;
  try {
    records = JSON.parse(readFileSync(batchFile, 'utf8'));
  } catch (e) {
    console.error(`  ERROR reading ${batchFile.split('/').pop()}: ${e.message}`);
    totalErrors++;
    continue;
  }

  let batchInserted = 0;
  let batchSkipped = 0;

  for (let j = 0; j < records.length; j += BATCH_SIZE_INSERT) {
    const chunk = records.slice(j, j + BATCH_SIZE_INSERT);
    try {
      const result = await buildings.insertMany(chunk, { ordered: false });
      batchInserted += result.insertedCount;
    } catch (e) {
      if (e.code === 11000 || e.writeErrors) {
        const inserted = e.result?.nInserted || e.insertedCount || 0;
        batchInserted += inserted;
        batchSkipped += chunk.length - inserted;
      } else {
        totalErrors++;
      }
    }
  }

  totalInserted += batchInserted;
  totalSkipped += batchSkipped;

  if ((i + 1) % 20 === 0 || i === batchFiles.length - 1) {
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(0);
    const rate = totalInserted / Math.max(1, elapsed);
    const remaining = batchFiles.length - i - 1;
    const eta = remaining > 0 ? Math.round(remaining * records.length / Math.max(1, rate)) : 0;
    console.log(
      `Batch ${i+1}/${batchFiles.length} | ` +
      `Inserted: ${totalInserted.toLocaleString()} | ` +
      `Skipped: ${totalSkipped.toLocaleString()} | ` +
      `Rate: ${rate.toFixed(0)}/s | ETA: ${eta}s`
    );
  }
}

const totalElapsed = ((Date.now() - startTime) / 1000).toFixed(1);
console.log();
console.log('='.repeat(60));
console.log('IMPORT COMPLETE');
console.log('='.repeat(60));
console.log(`Total inserted: ${totalInserted.toLocaleString()}`);
console.log(`Total skipped (duplicates): ${totalSkipped.toLocaleString()}`);
console.log(`Total errors: ${totalErrors}`);
console.log(`Time elapsed: ${totalElapsed}s`);

const finalCount = await buildings.countDocuments();
console.log(`Total buildings in database: ${finalCount.toLocaleString()}`);

await mongoose.disconnect();
console.log('DONE');
