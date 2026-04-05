import { MongoClient } from 'mongodb';

const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';
const KEEP = ['SAROBOLLOT-242003', 'SAROBOLLOT-242004', 'SAROBOLLOT-242005'];

const client = await MongoClient.connect(MONGODB_URI);
const col = client.db().collection('buildings');

// Reset syncedToArcGIS for any remaining test buildings
const resetResult = await col.updateMany(
  { syncedToArcGIS: true, buildingId: { $nin: KEEP } },
  { $set: { syncedToArcGIS: false, arcgisSyncedAt: null } }
);
console.log('Reset remaining test buildings:', resetResult.modifiedCount);

// Hard delete all test records (anything not in the keep list)
const delResult = await col.deleteMany({ buildingId: { $nin: KEEP } });
console.log('Deleted test MongoDB records:', delResult.deletedCount);

// Verify the 3 SAROBOL buildings are intact
console.log('\n--- SAROBOL Buildings Status ---');
for (const bid of KEEP) {
  const b = await col.findOne({ buildingId: bid });
  if (b) {
    console.log(`✅ ${bid}: syncedToArcGIS=${b.syncedToArcGIS}, arcgisBuildingId="${b.arcgisBuildingId}"`);
  } else {
    console.log(`⚠️  ${bid}: NOT FOUND`);
  }
}

const total = await col.countDocuments();
console.log(`\nTotal buildings remaining in MongoDB: ${total}`);

await client.close();
