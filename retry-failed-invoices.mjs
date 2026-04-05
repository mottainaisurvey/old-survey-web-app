#!/usr/bin/env node

/**
 * Automatic Retry Script for Failed Zoho Invoices
 * 
 * This script retries all failed Zoho invoice attempts that are stored in the
 * failedzohoinvoices collection. It processes them in batches to respect
 * Zoho's API rate limits (100 requests/minute).
 * 
 * Usage: node retry-failed-invoices.mjs [--batch-size=50] [--dry-run]
 */

import mongoose from 'mongoose';
import { createInvoiceZohoBooks } from './src/utils/zohoBooks.js';
import FailedZohoInvoice from './src/Models/FailedZohoInvoice.js';
import MonthlyBillData from './src/Models/monthlyBillData.js';

// Configuration
const BATCH_SIZE = parseInt(process.argv.find(arg => arg.startsWith('--batch-size='))?.split('=')[1] || '50');
const DRY_RUN = process.argv.includes('--dry-run');
const RATE_LIMIT_DELAY = 700; // ms between requests (100 req/min = 600ms, adding buffer)

// Statistics
const stats = {
    total: 0,
    success: 0,
    failed: 0,
    skipped: 0,
    startTime: new Date(),
};

/**
 * Sleep for specified milliseconds
 */
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Retry a single failed invoice
 */
async function retryFailedInvoice(failedInvoice) {
    try {
        console.log(`\n[${stats.success + stats.failed + stats.skipped + 1}/${stats.total}] Retrying invoice for building: ${failedInvoice.buildingId}`);
        
        if (DRY_RUN) {
            console.log('  [DRY RUN] Would retry this invoice');
            stats.skipped++;
            return { success: true, dryRun: true };
        }

        // Get the monthly bill data for this building
        const monthlyBillData = await MonthlyBillData.findOne({
            building_id: failedInvoice.buildingId
        }).sort({ createdAt: -1 });

        if (!monthlyBillData) {
            console.log(`  ⚠️  No monthly bill data found for ${failedInvoice.buildingId}`);
            stats.skipped++;
            return { success: false, reason: 'no_bill_data' };
        }

        // Prepare invoice data
        const invoiceData = {
            building_id: monthlyBillData.building_id,
            customer_name: monthlyBillData.customer_name,
            customer_email: monthlyBillData.customer_email,
            customer_phone: monthlyBillData.customer_phone,
            customer_address: monthlyBillData.customer_address,
            customer_type: monthlyBillData.customer_type,
            pickups: monthlyBillData.pickups || [],
            total_amount: monthlyBillData.total_amount,
            outstanding_balance: monthlyBillData.outstanding_balance || 0,
            month: monthlyBillData.month,
            year: monthlyBillData.year,
        };

        // Retry the invoice creation
        const result = await createInvoiceZohoBooks(invoiceData);

        if (result && result.invoice_id) {
            console.log(`  ✅ Success! Invoice ID: ${result.invoice_id}`);
            
            // Remove from failed queue
            await FailedZohoInvoice.deleteOne({ _id: failedInvoice._id });
            
            stats.success++;
            return { success: true, invoiceId: result.invoice_id };
        } else {
            console.log(`  ❌ Failed: No invoice ID returned`);
            stats.failed++;
            return { success: false, reason: 'no_invoice_id' };
        }

    } catch (error) {
        console.log(`  ❌ Error: ${error.message}`);
        stats.failed++;
        return { success: false, error: error.message };
    }
}

/**
 * Process failed invoices in batches
 */
async function processBatch(failedInvoices) {
    console.log(`\n📦 Processing batch of ${failedInvoices.length} invoices...`);
    
    for (const failedInvoice of failedInvoices) {
        await retryFailedInvoice(failedInvoice);
        
        // Rate limiting: wait between requests
        await sleep(RATE_LIMIT_DELAY);
    }
}

/**
 * Main execution
 */
async function main() {
    try {
        console.log('🚀 Starting Failed Invoice Retry Script');
        console.log(`📊 Configuration:`);
        console.log(`   - Batch Size: ${BATCH_SIZE}`);
        console.log(`   - Dry Run: ${DRY_RUN ? 'YES' : 'NO'}`);
        console.log(`   - Rate Limit Delay: ${RATE_LIMIT_DELAY}ms`);
        
        // Connect to MongoDB
        console.log('\n📡 Connecting to MongoDB...');
        await mongoose.connect('mongodb://127.0.0.1:27017/arcgis');
        console.log('✅ Connected to MongoDB');

        // Get total count
        stats.total = await FailedZohoInvoice.countDocuments();
        console.log(`\n📋 Found ${stats.total} failed invoices to retry`);

        if (stats.total === 0) {
            console.log('✅ No failed invoices to retry!');
            process.exit(0);
        }

        if (DRY_RUN) {
            console.log('\n⚠️  DRY RUN MODE - No actual changes will be made\n');
        }

        // Process in batches
        let processed = 0;
        while (processed < stats.total) {
            const failedInvoices = await FailedZohoInvoice.find()
                .sort({ createdAt: 1 }) // Oldest first
                .limit(BATCH_SIZE)
                .lean();

            if (failedInvoices.length === 0) {
                break;
            }

            await processBatch(failedInvoices);
            processed += failedInvoices.length;

            // Progress update
            const progress = ((processed / stats.total) * 100).toFixed(1);
            console.log(`\n📈 Progress: ${processed}/${stats.total} (${progress}%)`);
            console.log(`   ✅ Success: ${stats.success}`);
            console.log(`   ❌ Failed: ${stats.failed}`);
            console.log(`   ⏭️  Skipped: ${stats.skipped}`);
        }

        // Final statistics
        const duration = Math.round((new Date() - stats.startTime) / 1000);
        console.log('\n' + '='.repeat(60));
        console.log('🎉 Retry Process Complete!');
        console.log('='.repeat(60));
        console.log(`📊 Final Statistics:`);
        console.log(`   Total Processed: ${stats.success + stats.failed + stats.skipped}`);
        console.log(`   ✅ Successful: ${stats.success}`);
        console.log(`   ❌ Failed: ${stats.failed}`);
        console.log(`   ⏭️  Skipped: ${stats.skipped}`);
        console.log(`   ⏱️  Duration: ${duration}s`);
        console.log(`   📈 Success Rate: ${((stats.success / (stats.success + stats.failed)) * 100).toFixed(1)}%`);
        console.log('='.repeat(60));

        // Check remaining failed invoices
        const remaining = await FailedZohoInvoice.countDocuments();
        if (remaining > 0) {
            console.log(`\n⚠️  ${remaining} failed invoices still in queue`);
            console.log(`   These may need manual review or another retry attempt`);
        } else {
            console.log(`\n✅ All failed invoices have been processed!`);
        }

    } catch (error) {
        console.error('\n❌ Fatal Error:', error);
        process.exit(1);
    } finally {
        await mongoose.disconnect();
        console.log('\n👋 Disconnected from MongoDB');
    }
}

// Run the script
main().catch(error => {
    console.error('Unhandled error:', error);
    process.exit(1);
});
