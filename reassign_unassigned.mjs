/**
 * Reassign FCT-UNASSIGNED buildings to nearest named FCT district
 * Uses Haversine distance from building centroid to district centroid
 * Also renames FCT-UNASSIGNED to FCT-RURAL for any remaining ones
 */
import mongoose from 'mongoose';

const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';

// District centroids (lat, lon) derived from bounding boxes
const DISTRICT_CENTROIDS = [
  { lotCode: 'FCT-ABAJI', lat: 8.8143, lon: 6.9436 },
  { lotCode: 'FCT-ASOKORO', lat: 9.0407, lon: 7.5204 },
  { lotCode: 'FCT-BWARI', lat: 9.2872, lon: 7.3816 },
  { lotCode: 'FCT-CENTRAL-BUSINESS-DISTRICT', lat: 9.0579, lon: 7.4875 },
  { lotCode: 'FCT-DAKIBIYU', lat: 9.0545, lon: 7.4243 },
  { lotCode: 'FCT-DURUMI', lat: 9.0286, lon: 7.4272 },
  { lotCode: 'FCT-GARKI-I', lat: 9.0534, lon: 7.4761 },
  { lotCode: 'FCT-GARKI-II', lat: 9.0534, lon: 7.4761 },
  { lotCode: 'FCT-GUDU', lat: 9.0108, lon: 7.4646 },
  { lotCode: 'FCT-GUZAPE', lat: 9.0122, lon: 7.5076 },
  { lotCode: 'FCT-GWAGWALADA', lat: 8.9432, lon: 7.0861 },
  { lotCode: 'FCT-GWARINPA', lat: 9.1038, lon: 7.3989 },
  { lotCode: 'FCT-JABI', lat: 9.0639, lon: 7.4225 },
  { lotCode: 'FCT-JAHI', lat: 9.1082, lon: 7.4404 },
  { lotCode: 'FCT-KADO', lat: 9.0904, lon: 7.4279 },
  { lotCode: 'FCT-KATAMPE', lat: 9.1021, lon: 7.4609 },
  { lotCode: 'FCT-KAURA', lat: 9.0019, lon: 7.4435 },
  { lotCode: 'FCT-KUJE', lat: 8.8755, lon: 7.2254 },
  { lotCode: 'FCT-KUKWABA', lat: 9.0343, lon: 7.4498 },
  { lotCode: 'FCT-KWALI', lat: 8.8803, lon: 6.9975 },
  { lotCode: 'FCT-MABUSHI', lat: 9.0833, lon: 7.4512 },
  { lotCode: 'FCT-MAITAMA', lat: 9.0895, lon: 7.4928 },
  { lotCode: 'FCT-MUNICIPAL-AREA-COUNCIL', lat: 9.0579, lon: 7.4875 },
  { lotCode: 'FCT-UTAKO', lat: 9.0687, lon: 7.4442 },
  { lotCode: 'FCT-WUSE', lat: 9.0631, lon: 7.4696 },
  { lotCode: 'FCT-WUSE-II', lat: 9.0752, lon: 7.4754 },
  { lotCode: 'FCT-WUYE', lat: 9.0469, lon: 7.4417 },
];

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180) * Math.cos(lat2*Math.PI/180) * Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

function nearestDistrict(lat, lon) {
  let minDist = Infinity, nearest = null;
  for (const d of DISTRICT_CENTROIDS) {
    const dist = haversine(lat, lon, d.lat, d.lon);
    if (dist < minDist) { minDist = dist; nearest = d; }
  }
  return nearest;
}

console.log('='.repeat(60));
console.log('REASSIGNING FCT-UNASSIGNED BUILDINGS');
console.log('='.repeat(60));

await mongoose.connect(MONGODB_URI);
const db = mongoose.connection.db;
const buildings = db.collection('buildings');

// Count unassigned buildings
const unassignedCount = await buildings.countDocuments({ lotCode: 'FCT-UNASSIGNED' });
console.log(`FCT-UNASSIGNED buildings to reassign: ${unassignedCount.toLocaleString()}`);

if (unassignedCount === 0) {
  console.log('No FCT-UNASSIGNED buildings found. Checking for FCT-RURAL...');
  const ruralCount = await buildings.countDocuments({ lotCode: 'FCT-RURAL' });
  console.log(`FCT-RURAL buildings: ${ruralCount.toLocaleString()}`);
  await mongoose.disconnect();
  process.exit(0);
}

// Process in batches of 1000
const BATCH_SIZE = 1000;
let processed = 0;
let reassigned = 0;
const districtCounts = {};
const startTime = Date.now();

const cursor = buildings.find({ lotCode: 'FCT-UNASSIGNED' }).batchSize(BATCH_SIZE);

const bulkOps = [];

for await (const building of cursor) {
  const lat = building.gpsLatitude;
  const lon = building.gpsLongitude;
  
  if (!lat || !lon) {
    // No GPS - assign to FCT-RURAL
    bulkOps.push({
      updateOne: {
        filter: { _id: building._id },
        update: { $set: { lotCode: 'FCT-RURAL', address: building.address?.replace('FCT-UNASSIGNED', 'Rural FCT') || building.address } }
      }
    });
    districtCounts['FCT-RURAL'] = (districtCounts['FCT-RURAL'] || 0) + 1;
  } else {
    const nearest = nearestDistrict(lat, lon);
    const newLotCode = nearest.lotCode;
    bulkOps.push({
      updateOne: {
        filter: { _id: building._id },
        update: { $set: { lotCode: newLotCode, address: building.address?.replace('FCT-UNASSIGNED', newLotCode.replace('FCT-', '')) || building.address } }
      }
    });
    districtCounts[newLotCode] = (districtCounts[newLotCode] || 0) + 1;
  }
  
  processed++;
  reassigned++;
  
  if (bulkOps.length >= BATCH_SIZE) {
    await buildings.bulkWrite(bulkOps, { ordered: false });
    bulkOps.length = 0;
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(0);
    console.log(`  Processed ${processed.toLocaleString()} | ${elapsed}s`);
  }
}

if (bulkOps.length > 0) {
  await buildings.bulkWrite(bulkOps, { ordered: false });
}

const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
console.log();
console.log('='.repeat(60));
console.log('REASSIGNMENT COMPLETE');
console.log('='.repeat(60));
console.log(`Total reassigned: ${reassigned.toLocaleString()}`);
console.log(`Time: ${elapsed}s`);
console.log();
console.log('Reassigned to districts:');
for (const [code, count] of Object.entries(districtCounts).sort((a,b) => b[1]-a[1])) {
  console.log(`  ${code}: ${count.toLocaleString()}`);
}

// Final verification
const remaining = await buildings.countDocuments({ lotCode: 'FCT-UNASSIGNED' });
console.log(`\nRemaining FCT-UNASSIGNED: ${remaining}`);

await mongoose.disconnect();
console.log('DONE');
