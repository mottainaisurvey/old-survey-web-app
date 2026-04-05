// Monthly Billing Investigation Script
// Purpose: Check monthly billing pickups and their status
// Date: December 2, 2025

import dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config({ path: '/var/www/upwork.kowope.xyz/.env' });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://1muser:1muser123456@A@localhost:27017/mottainai?authSource=admin';

async function investigate() {
    try {
        console.log('=== MONTHLY BILLING INVESTIGATION ===\n');
        
        await mongoose.connect(MONGODB_URI);
        console.log('✅ Connected to MongoDB\n');
        
        const formSubmissionSchema = new mongoose.Schema({}, { strict: false, collection: 'formsubmissions' });
        const FormSubmission = mongoose.model('FormSubmission', formSubmissionSchema);
        
        const monthlyBillDataSchema = new mongoose.Schema({}, { strict: false, collection: 'monthlybilldatas' });
        const MonthlyBillData = mongoose.model('MonthlyBillData', monthlyBillDataSchema);
        
        // 1. Count monthly billing pickups
        const totalMonthlyPickups = await FormSubmission.countDocuments({ customerType: 'monthly' });
        console.log(`📊 Total monthly billing pickups: ${totalMonthlyPickups}`);
        
        // 2. Count Nov 29 monthly pickups (the ones showing "Pending")
        const nov29Start = new Date('2025-11-29T00:00:00Z');
        const nov29End = new Date('2025-11-30T00:00:00Z');
        
        const nov29MonthlyPickups = await FormSubmission.find({
            customerType: 'monthly',
            createdAt: { $gte: nov29Start, $lt: nov29End }
        }).lean();
        
        console.log(`\n📅 Nov 29 monthly billing pickups: ${nov29MonthlyPickups.length}`);
        
        if (nov29MonthlyPickups.length > 0) {
            console.log('\nSample Nov 29 pickups:');
            nov29MonthlyPickups.slice(0, 5).forEach(pickup => {
                console.log(`  - Building: ${pickup.buildingId}`);
                console.log(`    Bin Type: ${pickup.binType}`);
                console.log(`    Quantity: ${pickup.binQuantity}`);
                console.log(`    Amount: ₦${pickup.amount || 0}`);
                console.log(`    Zoho Invoice: ${pickup.zohoInvoiceId || 'None'}`);
                console.log('');
            });
        }
        
        // 3. Check monthlybilldatas collection
        const totalMonthlyBillData = await MonthlyBillData.countDocuments();
        console.log(`\n📋 Total monthlybilldatas records: ${totalMonthlyBillData}`);
        
        // 4. Check if Nov 29 pickups are in monthlybilldatas
        const nov29BillData = await MonthlyBillData.find({
            createdAt: { $gte: nov29Start, $lt: nov29End }
        }).lean();
        
        console.log(`📅 Nov 29 monthlybilldatas records: ${nov29BillData.length}`);
        
        if (nov29BillData.length > 0) {
            console.log('\nSample Nov 29 bill data:');
            nov29BillData.slice(0, 3).forEach(bill => {
                console.log(`  - Building: ${bill.buildingId}`);
                console.log(`    Customer: ${bill.customerName}`);
                console.log(`    Pickups: ${bill.pickups?.length || 0}`);
                console.log(`    Total Amount: ₦${bill.totalAmount || 0}`);
                console.log('');
            });
        }
        
        // 5. Check monthly billing pickups WITHOUT Zoho invoices
        const monthlyWithoutInvoices = await FormSubmission.countDocuments({
            customerType: 'monthly',
            $or: [
                { zohoInvoiceId: { $exists: false } },
                { zohoInvoiceId: null }
            ]
        });
        
        console.log(`\n⚠️  Monthly pickups without Zoho invoices: ${monthlyWithoutInvoices}`);
        
        // 6. Check monthly billing pickups WITH Zoho invoices
        const monthlyWithInvoices = await FormSubmission.countDocuments({
            customerType: 'monthly',
            zohoInvoiceId: { $exists: true, $ne: null }
        });
        
        console.log(`✅ Monthly pickups with Zoho invoices: ${monthlyWithInvoices}`);
        
        // 7. Check the specific buildings from the screenshot
        const buildings = [
            '409171 OYSISW09 062',
            '30471 OYSISW09 062',
            '30438 OYSISW09 062',
            '1050090 OYSISW09 062'
        ];
        
        console.log('\n🔍 Checking specific buildings from screenshot:');
        for (const buildingId of buildings) {
            const pickup = await FormSubmission.findOne({ buildingId }).lean();
            if (pickup) {
                console.log(`\n  Building: ${buildingId}`);
                console.log(`  Customer Type: ${pickup.customerType}`);
                console.log(`  Amount: ₦${pickup.amount || 0}`);
                console.log(`  Zoho Invoice: ${pickup.zohoInvoiceId || 'None'}`);
                console.log(`  Created: ${pickup.createdAt}`);
            } else {
                console.log(`\n  Building: ${buildingId} - NOT FOUND`);
            }
        }
        
        await mongoose.disconnect();
        console.log('\n✅ Investigation complete\n');
        
    } catch (error) {
        console.error('Investigation failed:', error);
        process.exit(1);
    }
}

investigate();
