/**
 * Import shapefile-derived FCT Abuja buildings into MongoDB
 * Replaces/updates Google Open Buildings data with authoritative shapefile data
 * 
 * Strategy:
 * - First, remove all existing MOTTAINAI buildings with source='google_open_buildings_v3'
 * - Then bulk-insert the shapefile buildings in batches
 */
import { MongoClient } from 'mongodb';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const MONGO_URI = 'mongodb://127.0.0.1:27017/arcgis';
const BATCH_DIR = '/tmp/shp_import_batches';
const COMPANY_ID = 'MOTTAINAI';

async function main() {
  const client = new MongoClient(MONGO_URI);
  
  try {
    await client.connect();
    const db = client.db('arcgis');
    const buildings = db.collection('buildings');
    
    console.log('Connected to MongoDB arcgis database');
    
    // Step 1: Count existing buildings
    const existingTotal = await buildings.countDocuments();
    const existingMottainai = await buildings.countDocuments({ companyId: COMPANY_ID });
    const existingGoogle = await buildings.countDocuments({ 
      companyId: COMPANY_ID, 
      source: 'google_open_buildings_v3' 
    });
    const existingShapefile = await buildings.countDocuments({ 
      companyId: COMPANY_ID, 
      source: 'arcgis_shapefile_v1' 
    });
    
    console.log(`\nExisting buildings:`);
    console.log(`  Total: ${existingTotal.toLocaleString()}`);
    console.log(`  MOTTAINAI: ${existingMottainai.toLocaleString()}`);
    console.log(`  Google Open Buildings: ${existingGoogle.toLocaleString()}`);
    console.log(`  Shapefile (already imported): ${existingShapefile.toLocaleString()}`);
    
    // Step 2: Remove existing Google Open Buildings for MOTTAINAI
    if (existingGoogle > 0) {
      console.log(`\nStep 1: Removing ${existingGoogle.toLocaleString()} Google Open Buildings records...`);
      const deleteResult = await buildings.deleteMany({ 
        companyId: COMPANY_ID, 
        source: 'google_open_buildings_v3' 
      });
      console.log(`  Deleted: ${deleteResult.deletedCount.toLocaleString()}`);
    } else {
      console.log('\nStep 1: No Google Open Buildings records to remove.');
    }
    
    // Step 3: Import shapefile batches
    const batchFiles = readdirSync(BATCH_DIR)
      .filter(f => f.endsWith('.json'))
      .sort();
    
    console.log(`\nStep 2: Importing ${batchFiles.length} batches from ${BATCH_DIR}...`);
    
    let totalInserted = 0;
    let totalDuplicates = 0;
    let totalErrors = 0;
    const startTime = Date.now();
    
    for (let i = 0; i < batchFiles.length; i++) {
      const batchFile = join(BATCH_DIR, batchFiles[i]);
      const records = JSON.parse(readFileSync(batchFile, 'utf8'));
      
      try {
        const result = await buildings.insertMany(records, { ordered: false });
        totalInserted += result.insertedCount;
      } catch (err) {
        if (err.code === 11000) {
          // Duplicate key - count how many succeeded
          const inserted = err.result?.nInserted || 0;
          const dupes = records.length - inserted;
          totalInserted += inserted;
          totalDuplicates += dupes;
        } else {
          totalErrors += records.length;
          console.error(`  Batch ${i} error: ${err.message}`);
        }
      }
      
      if ((i + 1) % 20 === 0 || i === batchFiles.length - 1) {
        const elapsed = (Date.now() - startTime) / 1000;
        const rate = totalInserted / Math.max(elapsed, 0.1);
        const remaining = batchFiles.length - i - 1;
        const eta = remaining * (records.length / Math.max(rate, 1));
        console.log(`  Batch ${i+1}/${batchFiles.length} | Inserted: ${totalInserted.toLocaleString()} | Dupes: ${totalDuplicates} | ETA: ${eta.toFixed(0)}s`);
      }
    }
    
    const elapsed = (Date.now() - startTime) / 1000;
    
    // Step 4: Final count
    const finalTotal = await buildings.countDocuments();
    const finalMottainai = await buildings.countDocuments({ companyId: COMPANY_ID });
    
    console.log('\n' + '='.repeat(60));
    console.log('IMPORT COMPLETE');
    console.log('='.repeat(60));
    console.log(`Time: ${elapsed.toFixed(1)}s`);
    console.log(`Inserted: ${totalInserted.toLocaleString()}`);
    console.log(`Duplicates skipped: ${totalDuplicates}`);
    console.log(`Errors: ${totalErrors}`);
    console.log(`Total buildings in DB: ${finalTotal.toLocaleString()}`);
    console.log(`MOTTAINAI buildings: ${finalMottainai.toLocaleString()}`);
    
  } finally {
    await client.close();
  }
}

main().catch(console.error);
