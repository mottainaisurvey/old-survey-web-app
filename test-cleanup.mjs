import mongoose from 'mongoose';
import FailedZohoInvoice from './src/Models/FailedZohoInvoice.js';

const MONGODB_URI = 'mongodb://localhost:27017/arcgis';

async function main() {
    await mongoose.connect(MONGODB_URI);
    console.log('Connected to MongoDB');
    
    const total = await FailedZohoInvoice.countDocuments();
    console.log('Total failures:', total);
    
    const byStatus = await FailedZohoInvoice.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);
    
    console.log('By status:');
    byStatus.forEach(s => console.log(`  ${s._id}: ${s.count}`));
    
    await mongoose.disconnect();
}

main().catch(console.error);
