#!/usr/bin/env node
/**
 * Phase 2: Create Missing Invoices in Zoho Books
 * Uses the improved retry helper with deduplication
 */

import { MongoClient } from 'mongodb';
import fs from 'fs';
import { createInvoiceZohoBooks } from './src/utils/zohoBooks.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/arcgis';

// Get company filter from command line argument
const companyFilter = process.argv[2] || 'ALL';
const batchSize = parseInt(process.argv[3]) || 50;
const dryRun = process.argv[4] === '--dry-run';

console.log('='.repeat(80));
console.log('PHASE 2: CREATE MISSING INVOICES');
console.log('='.repeat(80));
console.log(`Company Filter: ${companyFilter}`);
console.log(`Batch Size: ${batchSize}`);
console.log(`Dry Run: ${dryRun ? 'YES' : 'NO'}`);
console.log('='.repeat(80));

async function main() {
  const client = new MongoClient(MONGODB_URI);
  
  try {
    await client.connect();
    console.log('✅ Connected to MongoDB');
    
    const db = client.db();
    const collection = db.collection('failedzohoinvoices');
    
    // Build query based on company filter
    const query = {
      createdAt: {
        $gte: new Date('2025-11-24T00:00:00Z'),
        $lte: new Date('2025-12-05T23:59:59Z')
      },
      status: { $ne: 'success' },
      buildingId: { $not: { $regex: /^[0-9]+ LASIKA06 006$/ } }
    };
    
    if (companyFilter !== 'ALL') {
      query.buildingId = { $regex: new RegExp(`^[0-9]+ ${companyFilter} `) };
    }
    
    // Get all true failures for this company
    const failures = await collection.find(query).toArray();
    
    console.log(`\n📊 Found ${failures.length} failure records for ${companyFilter}`);
    
    // Deduplicate by building ID (keep first occurrence)
    const uniqueFailures = [];
    const seenBuildings = new Set();
    
    for (const failure of failures) {
      const buildingId = failure.buildingId;
      if (!seenBuildings.has(buildingId)) {
        seenBuildings.add(buildingId);
        uniqueFailures.push(failure);
      }
    }
    
    console.log(`📋 Unique buildings to process: ${uniqueFailures.length}`);
    
    if (dryRun) {
      console.log('\n🔍 DRY RUN - No invoices will be created');
      console.log('\nSample records:');
      uniqueFailures.slice(0, 5).forEach((f, i) => {
        console.log(`  ${i+1}. ${f.buildingId} - ${f.splitCode} - ${new Date(f.createdAt).toISOString()}`);
      });
      return;
    }
    
    // Process in batches
    const results = {
      success: 0,
      failed: 0,
      skipped: 0,
      errors: []
    };
    
    console.log(`\n🚀 Starting invoice creation in batches of ${batchSize}...`);
    
    for (let i = 0; i < uniqueFailures.length; i += batchSize) {
      const batch = uniqueFailures.slice(i, i + batchSize);
      const batchNum = Math.floor(i / batchSize) + 1;
      const totalBatches = Math.ceil(uniqueFailures.length / batchSize);
      
      console.log(`\n${'='.repeat(80)}`);
      console.log(`BATCH ${batchNum}/${totalBatches} (${batch.length} invoices)`);
      console.log('='.repeat(80));
      
      for (const failure of batch) {
        try {
          console.log(`\n⏳ Processing: ${failure.buildingId}`);
          
          // Extract form data for invoice creation
          const formData = failure.formData;
          const userInfo = failure.userInfo;
          
          // Create invoice using Zoho Books API
          const result = await createInvoiceZohoBooks({
            buildingId: failure.buildingId,
            formData: formData,
            splitCode: failure.splitCode,
            userInfo: userInfo
          });
          
          if (result && result.invoice && result.invoice.invoice_id) {
            console.log(`✅ Invoice created: ${result.invoice.invoice_id}`);
            
            // Update failure record to mark as success
            await collection.updateOne(
              { _id: failure._id },
              {
                $set: {
                  status: 'success',
                  zohoInvoiceId: result.invoice.invoice_id,
                  resolvedAt: new Date(),
                  notes: 'Invoice created via Phase 2 recovery script - Dec 9, 2025'
                }
              }
            );
            
            results.success++;
          } else {
            console.log(`⚠️  Invoice creation returned unexpected result`);
            results.skipped++;
          }
          
        } catch (error) {
          console.error(`❌ Error creating invoice for ${failure.buildingId}:`, error.message);
          results.failed++;
          results.errors.push({
            buildingId: failure.buildingId,
            error: error.message
          });
        }
        
        // Small delay to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      
      // Progress report after each batch
      console.log(`\n📊 Batch ${batchNum} Complete:`);
      console.log(`  Success: ${results.success}`);
      console.log(`  Failed: ${results.failed}`);
      console.log(`  Skipped: ${results.skipped}`);
      
      // Pause between batches
      if (i + batchSize < uniqueFailures.length) {
        console.log(`\n⏸️  Pausing 5 seconds before next batch...`);
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
    }
    
    // Final summary
    console.log(`\n${'='.repeat(80)}`);
    console.log('FINAL SUMMARY');
    console.log('='.repeat(80));
    console.log(`✅ Success: ${results.success} invoices created`);
    console.log(`❌ Failed: ${results.failed} invoices`);
    console.log(`⚠️  Skipped: ${results.skipped} invoices`);
    console.log(`📊 Total Processed: ${results.success + results.failed + results.skipped}`);
    
    if (results.errors.length > 0) {
      console.log(`\n❌ Errors (${results.errors.length}):`);
      results.errors.slice(0, 10).forEach((err, i) => {
        console.log(`  ${i+1}. ${err.buildingId}: ${err.error}`);
      });
      if (results.errors.length > 10) {
        console.log(`  ... and ${results.errors.length - 10} more errors`);
      }
    }
    
    // Save error log
    if (results.errors.length > 0) {
      const errorLog = {
        company: companyFilter,
        timestamp: new Date().toISOString(),
        errors: results.errors
      };
      fs.writeFileSync(
        `/var/www/upwork.kowope.xyz/invoice_creation_errors_${companyFilter}_${Date.now()}.json`,
        JSON.stringify(errorLog, null, 2)
      );
      console.log(`\n💾 Error log saved`);
    }
    
  } catch (error) {
    console.error('❌ Fatal Error:', error);
    process.exit(1);
  } finally {
    await client.close();
    console.log('\n✅ MongoDB connection closed');
  }
}

main();
