import mongoose from 'mongoose';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config({ path: '/var/www/upwork.kowope.xyz/.env' });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://1muser:1muser123456@A@localhost:27017/mottainai?authSource=admin';

console.log('Connecting to MongoDB...');
await mongoose.connect(MONGODB_URI);
console.log('✅ Connected\n');

// Define schema
const formSubmissionSchema = new mongoose.Schema({}, { strict: false, collection: 'formsubmissions' });
const FormSubmission = mongoose.model('FormSubmission', formSubmissionSchema);

// Get sample records
console.log('Sample pickup records with pricing data:\n');
const samples = await FormSubmission.find({})
    .select('buildingId amount binType binQuantity customerType wheeliePriceCustom')
    .limit(10)
    .lean();

samples.forEach((record, i) => {
    console.log(`${i + 1}. Building: ${record.buildingId}`);
    console.log(`   Amount: ${record.amount}`);
    console.log(`   Bin Type: ${record.binType}`);
    console.log(`   Bin Quantity: ${record.binQuantity}`);
    console.log(`   Customer Type: ${record.customerType}`);
    console.log(`   Wheelie Price Custom: ${record.wheeliePriceCustom}`);
    console.log('');
});

// Check how many have amounts
const withAmount = await FormSubmission.countDocuments({ amount: { $exists: true, $ne: null, $ne: 0 } });
const withoutAmount = await FormSubmission.countDocuments({ $or: [{ amount: { $exists: false } }, { amount: null }, { amount: 0 }] });
const total = await FormSubmission.countDocuments({});

console.log(`\nPricing Statistics:`);
console.log(`Total pickups: ${total}`);
console.log(`With amount > 0: ${withAmount} (${(withAmount/total*100).toFixed(1)}%)`);
console.log(`Without amount or ₦0: ${withoutAmount} (${(withoutAmount/total*100).toFixed(1)}%)`);

await mongoose.disconnect();
