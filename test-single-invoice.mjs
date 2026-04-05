// Test creating a single Zoho invoice
import dotenv from 'dotenv';
dotenv.config();

// Set environment variables BEFORE any other imports
process.env.ZOHO_ORGANIZATION_ID = '854644244';
process.env.ZOHO_BASE_URL = 'https://www.zohoapis.com/books/v3';

import mongoose from 'mongoose';
import { createZohoInvoiceWithRetry } from './src/utils/zohoRetryHelper.js';
import FailedZohoInvoice from './src/Models/FailedZohoInvoice.js';

console.log('=== TESTING SINGLE INVOICE CREATION ===\n');
console.log('Environment variables:');
console.log(`  ZOHO_ORGANIZATION_ID: ${process.env.ZOHO_ORGANIZATION_ID}`);
console.log(`  ZOHO_BASE_URL: ${process.env.ZOHO_BASE_URL}\n`);

try {
    // Connect to MongoDB
    await mongoose.connect('mongodb://127.0.0.1:27017/arcgis');
    console.log('✅ Connected to MongoDB\n');
    
    // Get one failed invoice record
    const failed = await FailedZohoInvoice.findOne({ status: 'failed' }).sort({ createdAt: 1 });
    
    if (!failed) {
        console.log('❌ No failed invoices found');
        process.exit(1);
    }
    
    console.log('Testing with failed invoice:');
    console.log(`  Building ID: ${failed.formData.building_id}`);
    console.log(`  Customer: ${failed.userInfo.fullName}`);
    console.log(`  Email: ${failed.userInfo.email}\n`);
    
    // Prepare user info
    const userInfo = {
        fullName: failed.userInfo.fullName || failed.formData.full_name,
        email: failed.userInfo.email || failed.formData.field_50 || 'billing@mottainai.africa',
        phone_number: failed.userInfo.phone_number || failed.formData.phone_number
    };
    
    console.log('Attempting to create invoice...\n');
    
    // Try to create invoice
    const zohoInvoice = await createZohoInvoiceWithRetry(
        userInfo,
        failed.formData,
        failed.metadata
    );
    
    if (zohoInvoice && zohoInvoice.invoice && zohoInvoice.invoice.invoice_id) {
        console.log('\n✅ SUCCESS! Invoice created:');
        console.log(`  Invoice ID: ${zohoInvoice.invoice.invoice_id}`);
        console.log(`  Invoice Number: ${zohoInvoice.invoice.invoice_number}`);
        console.log(`  Total: ${zohoInvoice.invoice.total}`);
    } else {
        console.log('\n❌ Failed to create invoice');
    }
    
    await mongoose.disconnect();
    process.exit(0);
    
} catch (error) {
    console.error('\n❌ Error:', error);
    console.error('\nFull error details:', JSON.stringify(error, null, 2));
    await mongoose.disconnect();
    process.exit(1);
}
