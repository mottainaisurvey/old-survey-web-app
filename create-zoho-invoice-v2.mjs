// Set Zoho credentials BEFORE any imports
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
 * Manually create Zoho invoice for a specific pickup
 */
async function createInvoiceForPickup(pickupId) {
    try {
        console.log(`[CreateInvoice] Connecting to MongoDB...`);
        await mongoose.connect(process.env.MONGODB_URI);
        console.log(`[CreateInvoice] Connected successfully`);
        
        // Find the pickup
        const pickup = await FormSubmission.findById(pickupId);
        
        if (!pickup) {
            console.error(`[CreateInvoice] Pickup not found: ${pickupId}`);
            process.exit(1);
        }
        
        console.log(`[CreateInvoice] Found pickup:`);
        console.log(`  Building: ${pickup.buildingId}`);
        console.log(`  Customer Type: ${pickup.customerType}`);
        console.log(`  Amount: ₦${pickup.amount}`);
        console.log(`  Date: ${pickup.pickUpDate}`);
        console.log(`  Current Zoho Status: ${pickup.zohoSyncStatus}`);
        
        if (pickup.zohoSyncStatus === 'success') {
            console.log(`[CreateInvoice] ⚠️  Pickup already synced to Zoho!`);
            console.log(`[CreateInvoice] Zoho Invoice ID: ${pickup.zohoInvoiceId}`);
            process.exit(0);
        }
        
        // Prepare userInfo - use test customer if empty
        const userInfo = {
            fullName: pickup.customerName && !pickup.customerName.startsWith('http') 
                ? pickup.customerName 
                : 'Mottainai Testing',
            email: pickup.customerEmail || 'test@mottainai.ng',
            phone_number: pickup.customerPhone || '+2348012345678'
        };
        
        // Prepare formData in the format expected by createInvoiceZohoBooks
        const formData = {
            bin_type: pickup.binType,
            bin_qty_per_pickup: pickup.binQuantity,
            building_id: pickup.buildingId,
            address: pickup.customerAddress || '',
            city: '',
            state: '',
            customer_type: pickup.customerType
        };
        
        console.log(`[CreateInvoice] Creating Zoho invoice with:`);
        console.log(`  Customer: ${userInfo.fullName} (${userInfo.email})`);
        console.log(`  Bin Type: ${formData.bin_type}`);
        console.log(`  Quantity: ${formData.bin_qty_per_pickup}`);
        console.log(`  Building: ${formData.building_id}`);
        
        // Create Zoho invoice
        const zohoResponse = await createInvoiceZohoBooks(userInfo, formData);
        
        if (!zohoResponse || !zohoResponse.invoice) {
            throw new Error('Zoho invoice creation failed - no invoice in response');
        }
        
        const zohoInvoice = zohoResponse.invoice;
        
        console.log(`[CreateInvoice] ✅ Zoho invoice created successfully!`);
        console.log(`  Invoice ID: ${zohoInvoice.invoice_id}`);
        console.log(`  Invoice Number: ${zohoInvoice.invoice_number}`);
        console.log(`  Customer ID: ${zohoInvoice.customer_id}`);
        console.log(`  Total: ${zohoInvoice.total}`);
        
        // Update pickup status
        pickup.zohoSyncStatus = 'success';
        pickup.zohoInvoiceId = zohoInvoice.invoice_id;
        pickup.zohoInvoiceNumber = zohoInvoice.invoice_number;
        await pickup.save();
        
        console.log(`[CreateInvoice] ✅ Pickup updated in database`);
        console.log(`[CreateInvoice] 🎉 Invoice creation complete!`);
        
        process.exit(0);
    } catch (error) {
        console.error(`[CreateInvoice] ❌ Error:`, error.message);
        if (error.response?.data) {
            console.error(`[CreateInvoice] Zoho API Error:`, JSON.stringify(error.response.data, null, 2));
        }
        console.error(error.stack);
        process.exit(1);
    } finally {
        await mongoose.connection.close();
    }
}

// Get pickup ID from command line
const pickupId = process.argv[2];

if (!pickupId) {
    console.error('Usage: node create-zoho-invoice-v2.mjs <pickup_id>');
    process.exit(1);
}

createInvoiceForPickup(pickupId);
