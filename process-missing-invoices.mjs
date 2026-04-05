import 'dotenv/config';
import mongoose from 'mongoose';
import MonthlyBillData from './src/Models/monthlyBillData.js';
import { createInvoiceZohoBooks } from './src/utils/zohoBooks.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/arcgis';

async function processMissingInvoices() {
    try {
        console.log('[ProcessInvoices] Connecting to MongoDB...');
        await mongoose.connect(MONGODB_URI);
        console.log('[ProcessInvoices] Connected successfully');
        
        // Find all billing records with quickbookInvoices = '000' during token expiry period
        const startTime = new Date('2025-11-29T07:56:00Z');
        const endTime = new Date('2025-11-29T13:15:00Z');
        
        const missingInvoices = await MonthlyBillData.find({
            createdAt: { $gte: startTime, $lte: endTime },
            quickbookInvoices: '000'
        }).sort({ createdAt: 1 });
        
        console.log(`[ProcessInvoices] Found ${missingInvoices.length} pickups without Zoho invoices`);
        console.log('');
        
        let successCount = 0;
        let errorCount = 0;
        const errors = [];
        
        for (let i = 0; i < missingInvoices.length; i++) {
            const record = missingInvoices[i];
            console.log(`[${i+1}/${missingInvoices.length}] Processing building: ${record.buildingId}`);
            
            try {
                // Prepare form data for invoice creation
                const formData = {
                    buildingId: record.buildingId,
                    amount: record.amount,
                    quantity: record.binQuantity || 1,
                    binType: record.nameBin || 'Unknown',
                    paymentType: record.isMonthly ? 'Monthly' : 'PAYT',
                    splitCode: record.splitCode,
                    month: record.month,
                    year: record.year
                };
                
                // Create invoice in Zoho Books
                const invoice = await createInvoiceZohoBooks({}, formData);
                
                if (invoice && invoice.invoice_id) {
                    // Update the billing record with invoice ID
                    await MonthlyBillData.findByIdAndUpdate(record._id, {
                        quickbookInvoices: invoice.invoice_id
                    });
                    
                    console.log(`  ✅ Invoice created: ${invoice.invoice_id}`);
                    successCount++;
                } else {
                    console.log(`  ⚠️  No invoice ID returned`);
                    errorCount++;
                    errors.push({ building: record.buildingId, error: 'No invoice ID' });
                }
            } catch (error) {
                console.log(`  ❌ Error: ${error.message}`);
                errorCount++;
                errors.push({ building: record.buildingId, error: error.message });
            }
            
            // Add a small delay to avoid rate limiting
            await new Promise(resolve => setTimeout(resolve, 500));
        }
        
        console.log('');
        console.log('=== SUMMARY ===');
        console.log(`Total pickups: ${missingInvoices.length}`);
        console.log(`✅ Invoices created: ${successCount}`);
        console.log(`❌ Errors: ${errorCount}`);
        
        if (errors.length > 0) {
            console.log('');
            console.log('=== ERRORS ===');
            errors.forEach(err => {
                console.log(`Building: ${err.building}, Error: ${err.error}`);
            });
        }
        
        await mongoose.connection.close();
        process.exit(0);
        
    } catch (error) {
        console.error('[ProcessInvoices] Fatal error:', error);
        await mongoose.connection.close();
        process.exit(1);
    }
}

processMissingInvoices();
