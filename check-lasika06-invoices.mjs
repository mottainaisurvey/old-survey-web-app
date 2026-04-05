import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config({ path: '/var/www/upwork.kowope.xyz/.env' });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://1muser:1muser123456@A@localhost:27017/mottainai?authSource=admin';

console.log('Connecting to MongoDB...');
await mongoose.connect(MONGODB_URI);
console.log('✅ Connected\n');

// Define schema
const formSubmissionSchema = new mongoose.Schema({}, { strict: false, collection: 'formsubmissions' });
const FormSubmission = mongoose.model('FormSubmission', formSubmissionSchema);

// Count LASIKA06 pickups
const totalLasika06 = await FormSubmission.countDocuments({ 
    buildingId: { $regex: /LASIKA06/i } 
});

const lasika06WithInvoices = await FormSubmission.countDocuments({ 
    buildingId: { $regex: /LASIKA06/i },
    zohoInvoiceId: { $exists: true, $ne: null }
});

const lasika06WithoutInvoices = totalLasika06 - lasika06WithInvoices;

// Count non-LASIKA06 pickups
const totalNonLasika06 = await FormSubmission.countDocuments({ 
    buildingId: { $not: { $regex: /LASIKA06/i } } 
});

const nonLasika06WithInvoices = await FormSubmission.countDocuments({ 
    buildingId: { $not: { $regex: /LASIKA06/i } },
    zohoInvoiceId: { $exists: true, $ne: null }
});

console.log('=== LASIKA06 INVOICE ANALYSIS ===\n');
console.log('LASIKA06 Pickups:');
console.log(`  Total: ${totalLasika06}`);
console.log(`  With Zoho invoices: ${lasika06WithInvoices} ❌ (SHOULD BE 0!)`);
console.log(`  Without invoices: ${lasika06WithoutInvoices} ✅`);
console.log('');
console.log('Non-LASIKA06 Pickups:');
console.log(`  Total: ${totalNonLasika06}`);
console.log(`  With Zoho invoices: ${nonLasika06WithInvoices}`);
console.log(`  Without invoices: ${totalNonLasika06 - nonLasika06WithInvoices}`);
console.log('');

// Get sample LASIKA06 pickups with invoices
if (lasika06WithInvoices > 0) {
    console.log('Sample LASIKA06 pickups with invoices (INCORRECT):');
    const samples = await FormSubmission.find({ 
        buildingId: { $regex: /LASIKA06/i },
        zohoInvoiceId: { $exists: true, $ne: null }
    }).select('buildingId zohoInvoiceId amount createdAt').limit(10).lean();
    
    samples.forEach((s, i) => {
        console.log(`  ${i + 1}. ${s.buildingId} - Invoice: ${s.zohoInvoiceId} - Amount: ₦${s.amount} - Date: ${s.createdAt}`);
    });
}

await mongoose.disconnect();
