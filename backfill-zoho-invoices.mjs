// Zoho Invoice Backfill Script
// Purpose: Create Zoho invoices for all failed records
// Date: December 1, 2025

import dotenv from 'dotenv';

// Set required environment variables BEFORE dotenv.config()
process.env.ZOHO_ORGANIZATION_ID = '854644244';
process.env.ZOHO_BASE_URL = 'https://www.zohoapis.com/books/v3';

// Load other environment variables from .env
dotenv.config();

import mongoose from 'mongoose';
import { createZohoInvoiceWithRetry } from './src/utils/zohoRetryHelper.js';
import FormSubmission from './src/Models/formSubmission.js';
import FailedZohoInvoice from './src/Models/FailedZohoInvoice.js';

// MongoDB connection
const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';

async function backfillZohoInvoices() {
    try {
        console.log('=== ZOHO INVOICE BACKFILL SCRIPT ===\n');
        
        // Connect to MongoDB
        await mongoose.connect(MONGODB_URI);
        console.log('✅ Connected to MongoDB\n');
        
        // Get all failed invoice records
        const failedInvoices = await FailedZohoInvoice.find({ status: 'failed' }).sort({ createdAt: 1 });
        console.log(`Found ${failedInvoices.length} failed invoice records\n`);
        
        if (failedInvoices.length === 0) {
            console.log('✅ No failed invoices to retry!\n');
            await mongoose.disconnect();
            process.exit(0);
        }
        
        let successCount = 0;
        let failCount = 0;
        let skippedCount = 0;
        
        console.log('Starting backfill process...\n');
        console.log('Progress: [' + '='.repeat(50) + ']\n');
        
        for (let i = 0; i < failedInvoices.length; i++) {
            const failed = failedInvoices[i];
            const progress = Math.floor((i / failedInvoices.length) * 50);
            const progressBar = '='.repeat(progress) + ' '.repeat(50 - progress);
            
            process.stdout.write(`\r[${progressBar}] ${i + 1}/${failedInvoices.length} (${successCount} ✅, ${failCount} ❌, ${skippedCount} ⏭️)`);
            
            try {
                // Check if pickup already has a Zoho invoice
                const pickup = await FormSubmission.findOne({ 
                    buildingId: failed.formData.building_id,
                    createdAt: { 
                        $gte: new Date(failed.createdAt.getTime() - 60000), // 1 minute before
                        $lte: new Date(failed.createdAt.getTime() + 60000)  // 1 minute after
                    }
                });
                
                if (pickup && pickup.zohoInvoiceId) {
                    skippedCount++;
                    // Mark as completed
                    await FailedZohoInvoice.updateOne(
                        { _id: failed._id },
                        { $set: { status: 'completed', retryCount: failed.retryCount + 1 } }
                    );
                    continue;
                }
                
                // Prepare user info
                const userInfo = {
                    fullName: failed.userInfo.fullName || failed.formData.full_name,
                    email: failed.userInfo.email || failed.formData.field_50 || 'billing@mottainai.africa',
                    phone_number: failed.userInfo.phone_number || failed.formData.phone_number
                };
                
                // Retry invoice creation
                const zohoInvoice = await createZohoInvoiceWithRetry(
                    userInfo,
                    failed.formData,
                    failed.metadata
                );
                
                if (zohoInvoice && zohoInvoice.invoice && zohoInvoice.invoice.invoice_id) {
                    successCount++;
                    
                    // Update pickup record with Zoho invoice ID
                    if (pickup) {
                        await FormSubmission.updateOne(
                            { _id: pickup._id },
                            { $set: { zohoInvoiceId: zohoInvoice.invoice.invoice_id } }
                        );
                    }
                    
                    // Mark failed invoice as completed
                    await FailedZohoInvoice.updateOne(
                        { _id: failed._id },
                        { $set: { status: 'completed', retryCount: failed.retryCount + 1 } }
                    );
                } else {
                    failCount++;
                    // Update retry count
                    await FailedZohoInvoice.updateOne(
                        { _id: failed._id },
                        { $inc: { retryCount: 1 } }
                    );
                }
                
                // Add delay to avoid rate limiting (200ms between requests to prevent token refresh rate limits)
                await new Promise(resolve => setTimeout(resolve, 200));
                
            } catch (error) {
                failCount++;
                console.error(`\n❌ Error processing invoice ${i + 1}:`, error.message);
                
                // Update retry count and error
                await FailedZohoInvoice.updateOne(
                    { _id: failed._id },
                    { 
                        $set: { error: error.message },
                        $inc: { retryCount: 1 }
                    }
                );
            }
        }
        
        console.log('\n\n=== BACKFILL COMPLETE ===');
        console.log(`✅ Successful: ${successCount}`);
        console.log(`❌ Failed: ${failCount}`);
        console.log(`⏭️ Skipped (already has invoice): ${skippedCount}`);
        console.log(`📊 Total processed: ${failedInvoices.length}\n`);
        
        // Verify results
        const remainingFailed = await FailedZohoInvoice.countDocuments({ status: 'failed' });
        const completed = await FailedZohoInvoice.countDocuments({ status: 'completed' });
        const pickupsWithInvoices = await FormSubmission.countDocuments({ zohoInvoiceId: { $exists: true, $ne: null } });
        
        console.log('=== VERIFICATION ===');
        console.log(`Remaining failed invoices: ${remainingFailed}`);
        console.log(`Completed invoices: ${completed}`);
        console.log(`Pickups with Zoho invoices: ${pickupsWithInvoices}\n`);
        
        await mongoose.disconnect();
        process.exit(0);
        
    } catch (error) {
        console.error('\n❌ Backfill script failed:', error);
        await mongoose.disconnect();
        process.exit(1);
    }
}

// Run the script
backfillZohoInvoices();
