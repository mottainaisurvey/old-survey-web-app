import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config({ path: '/var/www/upwork.kowope.xyz/.env' });

const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';

console.log('Connecting to MongoDB...');
await mongoose.connect(MONGODB_URI);
console.log('✅ Connected\n');

// Define schemas
const failedInvoiceSchema = new mongoose.Schema({}, { strict: false, collection: 'failedzohoinvoices' });
const FailedInvoice = mongoose.model('FailedInvoice', failedInvoiceSchema);

const formSubmissionSchema = new mongoose.Schema({}, { strict: false, collection: 'formsubmissions' });
const FormSubmission = mongoose.model('FormSubmission', formSubmissionSchema);

// Get a sample failed invoice
console.log('Sample failed invoice formData:\n');
const sample = await FailedInvoice.findOne({ status: 'completed' }).lean();

if (sample) {
    console.log('Failed Invoice ID:', sample._id);
    console.log('Building ID:', sample.formData?.building_id);
    console.log('\nformData fields:');
    console.log(JSON.stringify(sample.formData, null, 2));
    
    // Find corresponding pickup
    const pickup = await FormSubmission.findOne({ buildingId: sample.formData?.building_id }).lean();
    
    if (pickup) {
        console.log('\n\nCorresponding Pickup:');
        console.log('Building ID:', pickup.buildingId);
        console.log('Amount:', pickup.amount);
        console.log('Bin Type:', pickup.binType);
        console.log('Bin Quantity:', pickup.binQuantity);
    }
}

await mongoose.disconnect();
