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
        
        if (pickup.zohoSyncStatus === 'synced') {
            console.log(`[CreateInvoice] ⚠️  Pickup already synced to Zoho!`);
            console.log(`[CreateInvoice] Zoho Invoice ID: ${pickup.zohoInvoiceId}`);
            process.exit(0);
        }
        
        console.log(`[CreateInvoice] Creating Zoho invoice...`);
        
        // Create Zoho invoice
        const zohoInvoice = await createInvoiceZohoBooks(
            pickup.customerName,
            pickup.customerEmail,
            pickup.customerPhone,
            pickup.customerAddress,
            pickup.binType,
            pickup.binQuantity,
            pickup.amount,
            pickup.buildingId,
            pickup.pickUpDate
        );
        
        if (!zohoInvoice || !zohoInvoice.invoice_id) {
            throw new Error('Zoho invoice creation failed - no invoice_id returned');
        }
        
        console.log(`[CreateInvoice] ✅ Zoho invoice created successfully!`);
        console.log(`  Invoice ID: ${zohoInvoice.invoice_id}`);
        console.log(`  Invoice Number: ${zohoInvoice.invoice_number}`);
        
        // Update pickup status
        pickup.zohoSyncStatus = 'synced';
        pickup.zohoInvoiceId = zohoInvoice.invoice_id;
        pickup.zohoInvoiceNumber = zohoInvoice.invoice_number;
        await pickup.save();
        
        console.log(`[CreateInvoice] ✅ Pickup updated in database`);
        console.log(`[CreateInvoice] 🎉 Invoice creation complete!`);
        
        process.exit(0);
    } catch (error) {
        console.error(`[CreateInvoice] ❌ Error:`, error.message);
        console.error(error);
        process.exit(1);
    } finally {
        await mongoose.connection.close();
    }
}

// Get pickup ID from command line
const pickupId = process.argv[2];

if (!pickupId) {
    console.error('Usage: node create-zoho-invoice.mjs <pickup_id>');
    process.exit(1);
}

createInvoiceForPickup(pickupId);
