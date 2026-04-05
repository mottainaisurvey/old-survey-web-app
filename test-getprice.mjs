// Test script to verify getPrice() fix
process.env.ZOHO_ORGANIZATION_ID = '854644244';
process.env.ZOHO_CLIENT_ID = '1000.777ALMBZC841BBH2OUYJ9HU4J66VVK';
process.env.ZOHO_CLIENT_SECRET = '7ec783f8c19aff7e75e860d5baf233dcca846afe13';
process.env.ZOHO_REDIRECT_URI = 'https://upwork.kowope.xyz/oauth';
process.env.ZOHO_BASE_URL = 'https://www.zohoapis.com/books/v3';

import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();
import FormSubmission from './src/Models/formSubmission.js';
import { createInvoiceZohoBooks } from './src/utils/zohoBooks.js';

/**
 * Create a new test invoice with the fixed getPrice function
 */
async function testGetPriceFix() {
    try {
        console.log(`[TestGetPrice] Connecting to MongoDB...`);
        await mongoose.connect(process.env.MONGODB_URI);
        console.log(`[TestGetPrice] Connected successfully`);
        
        // Use the same pickup to test
        const pickupId = '692a26554be71dfd919a5a2c';
        const pickup = await FormSubmission.findById(pickupId);
        
        if (!pickup) {
            console.error(`[TestGetPrice] Pickup not found: ${pickupId}`);
            process.exit(1);
        }
        
        console.log(`[TestGetPrice] Testing with pickup:`);
        console.log(`  Building: ${pickup.buildingId}`);
        console.log(`  Amount: ₦${pickup.amount}`);
        console.log(`  Bin Type: ${pickup.binType}`);
        
        // Prepare test data
        const userInfo = {
            fullName: 'Test Customer 2',
            email: 'test2@mottainai.ng',
            phone_number: '+2348012345679'
        };
        
        const formData = {
            amount: pickup.amount,  // This should now be picked up by getPrice()
            bin_type: pickup.binType,
            bin_qty_per_pickup: pickup.binQuantity,
            building_id: pickup.buildingId,
            address: '',
            city: '',
            state: '',
            customer_type: pickup.customerType
        };
        
        console.log(`[TestGetPrice] Creating invoice with amount: ₦${formData.amount}`);
        
        // Create Zoho invoice
        const zohoResponse = await createInvoiceZohoBooks(userInfo, formData);
        
        if (!zohoResponse || !zohoResponse.invoice) {
            throw new Error('Invoice creation failed');
        }
        
        const zohoInvoice = zohoResponse.invoice;
        
        console.log(`[TestGetPrice] ✅ Invoice created successfully!`);
        console.log(`  Invoice ID: ${zohoInvoice.invoice_id}`);
        console.log(`  Invoice Number: ${zohoInvoice.invoice_number}`);
        console.log(`  Total: ₦${zohoInvoice.total}`);
        console.log(`  Sub Total: ₦${zohoInvoice.sub_total}`);
        
        if (zohoInvoice.total > 0) {
            console.log(`[TestGetPrice] 🎉 SUCCESS! Amount is correct (₦${zohoInvoice.total})`);
        } else {
            console.log(`[TestGetPrice] ⚠️  WARNING! Amount is still ₦0`);
        }
        
        process.exit(0);
    } catch (error) {
        console.error(`[TestGetPrice] ❌ Error:`, error.message);
        if (error.response?.data) {
            console.error(`[TestGetPrice] API Error:`, JSON.stringify(error.response.data, null, 2));
        }
        console.error(error.stack);
        process.exit(1);
    } finally {
        await mongoose.connection.close();
    }
}

testGetPriceFix();
