#!/usr/bin/env node
/**
 * Phase 1: Database Cleanup
 * 1. Delete 1,058 LASIKA06 records
 * 2. Mark 5 false failures as success
 */

import { MongoClient } from 'mongodb';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/arcgis';

console.log('='.repeat(80));
console.log('PHASE 1: DATABASE CLEANUP');
console.log('='.repeat(80));

async function main() {
  const client = new MongoClient(MONGODB_URI);
  
  try {
    await client.connect();
    console.log('✅ Connected to MongoDB');
    
    const db = client.db();
    const collection = db.collection('failedzohoinvoices');
    
    // Step 1: Count current records
    console.log('\n📊 Current State:');
    const totalCount = await collection.countDocuments({
      createdAt: {
        $gte: new Date('2025-11-24T00:00:00Z'),
        $lte: new Date('2025-12-05T23:59:59Z')
      }
    });
    console.log(`  Total failed records (Nov 24 - Dec 5): ${totalCount}`);
    
    // Step 2: Delete LASIKA06 records
    console.log('\n' + '='.repeat(80));
    console.log('STEP 1: Deleting LASIKA06 Records');
    console.log('='.repeat(80));
    
    const lasikaCount = await collection.countDocuments({
      buildingId: { $regex: /^[0-9]+ LASIKA06 006$/ },
      createdAt: {
        $gte: new Date('2025-11-24T00:00:00Z'),
        $lte: new Date('2025-12-05T23:59:59Z')
      }
    });
    
    console.log(`\n📋 LASIKA06 records to delete: ${lasikaCount}`);
    console.log('⏳ Deleting...');
    
    const deleteResult = await collection.deleteMany({
      buildingId: { $regex: /^[0-9]+ LASIKA06 006$/ },
      createdAt: {
        $gte: new Date('2025-11-24T00:00:00Z'),
        $lte: new Date('2025-12-05T23:59:59Z')
      }
    });
    
    console.log(`✅ Deleted ${deleteResult.deletedCount} LASIKA06 records`);
    
    if (deleteResult.deletedCount !== lasikaCount) {
      console.log(`⚠️  Warning: Expected ${lasikaCount}, deleted ${deleteResult.deletedCount}`);
    }
    
    // Step 3: Mark false failures as success
    console.log('\n' + '='.repeat(80));
    console.log('STEP 2: Marking False Failures as Success');
    console.log('='.repeat(80));
    
    // These are the 3 unique building IDs from false_failures_can_mark_success.csv
    // We need to read the CSV to get the exact building IDs
    const fs = await import('fs');
    const csvContent = fs.readFileSync('/var/www/upwork.kowope.xyz/false_failures_can_mark_success.csv', 'utf-8');
    const lines = csvContent.split('\n').slice(1); // Skip header
    const buildingIds = [...new Set(lines.filter(l => l.trim()).map(l => l.split(',')[0]))];
    
    console.log(`\n📋 Building IDs to mark as success: ${buildingIds.length}`);
    console.log('Building IDs:', buildingIds);
    
    console.log('⏳ Updating...');
    
    const updateResult = await collection.updateMany({
      buildingId: { $in: buildingIds },
      createdAt: {
        $gte: new Date('2025-11-24T00:00:00Z'),
        $lte: new Date('2025-12-05T23:59:59Z')
      }
    }, {
      $set: {
        status: 'success',
        notes: 'Invoice found in Zoho Books - marked as success via cross-reference analysis Dec 9, 2025'
      }
    });
    
    console.log(`✅ Updated ${updateResult.modifiedCount} records to status='success'`);
    
    // Step 4: Verify final state
    console.log('\n' + '='.repeat(80));
    console.log('VERIFICATION');
    console.log('='.repeat(80));
    
    const remainingCount = await collection.countDocuments({
      createdAt: {
        $gte: new Date('2025-11-24T00:00:00Z'),
        $lte: new Date('2025-12-05T23:59:59Z')
      }
    });
    
    const successCount = await collection.countDocuments({
      createdAt: {
        $gte: new Date('2025-11-24T00:00:00Z'),
        $lte: new Date('2025-12-05T23:59:59Z')
      },
      status: 'success'
    });
    
    const trueFailuresCount = await collection.countDocuments({
      createdAt: {
        $gte: new Date('2025-11-24T00:00:00Z'),
        $lte: new Date('2025-12-05T23:59:59Z')
      },
      buildingId: { $not: { $regex: /^[0-9]+ LASIKA06 006$/ } },
      status: { $ne: 'success' }
    });
    
    console.log(`\n📊 Final State:`);
    console.log(`  Total records remaining: ${remainingCount}`);
    console.log(`  Records marked as success: ${successCount}`);
    console.log(`  True failures remaining: ${trueFailuresCount}`);
    console.log(`  Expected true failures: 942`);
    
    if (trueFailuresCount === 942) {
      console.log('\n✅ Phase 1 Complete! Database cleanup successful.');
    } else {
      console.log(`\n⚠️  Warning: Expected 942 true failures, found ${trueFailuresCount}`);
    }
    
    console.log('\n' + '='.repeat(80));
    console.log('SUMMARY');
    console.log('='.repeat(80));
    console.log(`✅ Deleted: ${deleteResult.deletedCount} LASIKA06 records`);
    console.log(`✅ Updated: ${updateResult.modifiedCount} false failures to success`);
    console.log(`📋 Remaining: ${trueFailuresCount} true failures (ready for invoice creation)`);
    
  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  } finally {
    await client.close();
    console.log('\n✅ MongoDB connection closed');
  }
}

main();
