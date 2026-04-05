// LASIKA06 Invoice Cleanup Script
// Purpose: Void incorrect Zoho invoices and clear invoice IDs from LASIKA06 pickups
// Date: December 1, 2025

import dotenv from 'dotenv';
import mongoose from 'mongoose';
import axios from 'axios';

// Load environment variables
dotenv.config({ path: '/var/www/upwork.kowope.xyz/.env' });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://1muser:1muser123456@A@localhost:27017/mottainai?authSource=admin';
const ZOHO_ORGANIZATION_ID = '854644244';
const ZOHO_BASE_URL = 'https://www.zohoapis.com/books/v3';

// Import Zoho token helper
import ZohoToken from '/var/www/upwork.kowope.xyz/src/Models/zohoToken.js';

// Get Zoho access token
async function getAccessToken() {
    const tokenRecord = await ZohoToken.findOne().sort({ createdAt: -1 });
    if (!tokenRecord) {
        throw new Error('No Zoho token found');
    }
    return tokenRecord.access_token;
}

// Void a Zoho invoice
async function voidZohoInvoice(invoiceId) {
    try {
        const accessToken = await getAccessToken();
        const url = `${ZOHO_BASE_URL}/invoices/${invoiceId}/status/void?organization_id=${ZOHO_ORGANIZATION_ID}`;
        
        await axios.post(url, {}, {
            headers: {
                'Authorization': `Zoho-oauthtoken ${accessToken}`,
                'Content-Type': 'application/json'
            }
        });
        
        return true;
    } catch (error) {
        console.error(`Failed to void invoice ${invoiceId}:`, error.response?.data || error.message);
        return false;
    }
}

async function cleanup() {
    try {
        console.log('=== LASIKA06 INVOICE CLEANUP ===\n');
        
        // Connect to MongoDB
        await mongoose.connect(MONGODB_URI);
        console.log('✅ Connected to MongoDB\n');
        
        // Define schema
        const formSubmissionSchema = new mongoose.Schema({}, { strict: false, collection: 'formsubmissions' });
        const FormSubmission = mongoose.model('FormSubmission', formSubmissionSchema);
        
        // Get all LASIKA06 pickups with Zoho invoices
        const lasika06Pickups = await FormSubmission.find({
            buildingId: { $regex: /LASIKA06/i },
            zohoInvoiceId: { $exists: true, $ne: null }
        }).lean();
        
        console.log(`Found ${lasika06Pickups.length} LASIKA06 pickups with Zoho invoices\n`);
        
        if (lasika06Pickups.length === 0) {
            console.log('✅ No cleanup needed!\n');
            await mongoose.disconnect();
            return;
        }
        
        let voidedCount = 0;
        let failedCount = 0;
        let clearedCount = 0;
        
        console.log('Starting cleanup process...\n');
        
        for (let i = 0; i < lasika06Pickups.length; i++) {
            const pickup = lasika06Pickups[i];
            const progress = Math.floor((i / lasika06Pickups.length) * 50);
            const progressBar = '='.repeat(progress) + ' '.repeat(50 - progress);
            
            process.stdout.write(`\r[${progressBar}] ${i + 1}/${lasika06Pickups.length} (${voidedCount} voided, ${failedCount} failed)`);
            
            try {
                // Void the Zoho invoice
                const voided = await voidZohoInvoice(pickup.zohoInvoiceId);
                
                if (voided) {
                    voidedCount++;
                } else {
                    failedCount++;
                }
                
                // Clear the zohoInvoiceId from pickup record regardless of void success
                await FormSubmission.updateOne(
                    { _id: pickup._id },
                    { $unset: { zohoInvoiceId: "" } }
                );
                clearedCount++;
                
                // Add delay to avoid rate limiting
                await new Promise(resolve => setTimeout(resolve, 200));
                
            } catch (error) {
                failedCount++;
                console.error(`\n❌ Error processing ${pickup.buildingId}:`, error.message);
            }
        }
        
        console.log('\n\n=== CLEANUP COMPLETE ===');
        console.log(`✅ Invoices voided in Zoho: ${voidedCount}`);
        console.log(`❌ Failed to void: ${failedCount}`);
        console.log(`✅ Invoice IDs cleared from database: ${clearedCount}`);
        console.log(`📊 Total processed: ${lasika06Pickups.length}\n`);
        
        // Verify results
        const remainingLasika06WithInvoices = await FormSubmission.countDocuments({
            buildingId: { $regex: /LASIKA06/i },
            zohoInvoiceId: { $exists: true, $ne: null }
        });
        
        console.log('=== VERIFICATION ===');
        console.log(`Remaining LASIKA06 pickups with invoice IDs: ${remainingLasika06WithInvoices}\n`);
        
        await mongoose.disconnect();
        
    } catch (error) {
        console.error('Cleanup failed:', error);
        process.exit(1);
    }
}

cleanup();
