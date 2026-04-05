import mongoose from 'mongoose';

// Pricing table (same as in formSubmission.js)
const BIN_PRICING = {
    '120 LITRE WHEELIE BIN': 2000,
    '240 LITRE WHEELIE BIN': 6000,
    '1100 LITRE MAMMOTH': 15000,
    '6 CBM SKIP BIN': 50000,
    '10 CBM SKIP BIN': 150000,
    '18 CBM DINO BIN': 200000,
    '27 CBM COMPACTOR': 300000,
    'Medium': 2000,
    'Low': 1000,
    'High': 3000
};

async function migrateFormSubmissions() {
    try {
        // Connect to MongoDB
        await mongoose.connect('mongodb://localhost:27017/arcgis');
        console.log('Connected to MongoDB');

        const FormSubmission = mongoose.model('FormSubmission', new mongoose.Schema({}, { strict: false }));

        // Get all form submissions
        const submissions = await FormSubmission.find({});
        console.log(`Found ${submissions.length} form submissions to migrate`);

        let updated = 0;
        let skipped = 0;

        for (const submission of submissions) {
            const updates = {};

            // Add createdAt from ObjectId timestamp if not present
            if (!submission.createdAt) {
                updates.createdAt = submission._id.getTimestamp();
            }

            // Calculate and add amount if not present
            if (!submission.amount || submission.amount === 0) {
                const binType = submission.binType;
                const binQuantity = submission.binQuantity || 1;
                const pricePerUnit = BIN_PRICING[binType] || 2000;
                updates.amount = pricePerUnit * binQuantity;
            }

            if (Object.keys(updates).length > 0) {
                await FormSubmission.updateOne({ _id: submission._id }, { $set: updates });
                console.log(`Updated ${submission._id}: createdAt=${updates.createdAt}, amount=${updates.amount}`);
                updated++;
            } else {
                skipped++;
            }
        }

        console.log(`\nMigration complete!`);
        console.log(`Updated: ${updated} records`);
        console.log(`Skipped: ${skipped} records (already had values)`);

        await mongoose.disconnect();
    } catch (error) {
        console.error('Migration failed:', error);
        process.exit(1);
    }
}

migrateFormSubmissions();
