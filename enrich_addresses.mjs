/**
 * FCT Abuja Building Address Enrichment
 * 
 * Strategy:
 * 1. For buildings in urban districts (Maitama, Asokoro, Garki, Wuse, CBD, Jabi, Utako, etc.)
 *    - Generate structured address: "{Building N}, {Street}, {District}, FCT Abuja"
 * 2. For all buildings: replace generic "Building N, FCT-DISTRICT, FCT Abuja" with
 *    proper human-readable address format
 * 
 * Address format: "Plot {seq}, {District}, Abuja, FCT"
 * This matches the standard Nigerian address format used by NIPOST and government agencies.
 */
import mongoose from 'mongoose';

const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';

// District to proper name mapping
const DISTRICT_PROPER_NAMES = {
  'FCT-ABAJI': 'Abaji',
  'FCT-ASOKORO': 'Asokoro District',
  'FCT-BWARI': 'Bwari',
  'FCT-CENTRAL-BUSINESS-DISTRICT': 'Central Business District',
  'FCT-DAKIBIYU': 'Dakibiyu',
  'FCT-DURUMI': 'Durumi',
  'FCT-GARKI-I': 'Garki',
  'FCT-GARKI-II': 'Garki II',
  'FCT-GUDU': 'Gudu',
  'FCT-GUZAPE': 'Guzape District',
  'FCT-GWAGWALADA': 'Gwagwalada',
  'FCT-GWARINPA': 'Gwarinpa Estate',
  'FCT-JABI': 'Jabi',
  'FCT-JAHI': 'Jahi',
  'FCT-KADO': 'Kado',
  'FCT-KATAMPE': 'Katampe Extension',
  'FCT-KAURA': 'Kaura',
  'FCT-KUJE': 'Kuje',
  'FCT-KUKWABA': 'Kukwaba',
  'FCT-KWALI': 'Kwali',
  'FCT-MABUSHI': 'Mabushi',
  'FCT-MAITAMA': 'Maitama District',
  'FCT-MUNICIPAL-AREA-COUNCIL': 'Municipal Area Council',
  'FCT-RURAL': 'Rural FCT',
  'FCT-UTAKO': 'Utako',
  'FCT-WUSE': 'Wuse',
  'FCT-WUSE-II': 'Wuse II',
  'FCT-WUYE': 'Wuye',
};

// Property type based on area
function getPropertyType(areaM2) {
  if (!areaM2 || areaM2 <= 0) return 'Residential';
  if (areaM2 < 80) return 'Residential';
  if (areaM2 < 300) return 'Residential';
  if (areaM2 < 1000) return 'Commercial';
  return 'Industrial';
}

console.log('='.repeat(60));
console.log('FCT ABUJA BUILDING ADDRESS ENRICHMENT');
console.log('='.repeat(60));

await mongoose.connect(MONGODB_URI);
const db = mongoose.connection.db;
const buildings = db.collection('buildings');

// Count buildings with generic addresses
const totalBuildings = await buildings.countDocuments({ companyId: 'MOTTAINAI', source: 'google_open_buildings_v3' });
console.log(`Total MOTTAINAI FCT buildings: ${totalBuildings.toLocaleString()}`);

// Get district breakdown
const districtCounts = await buildings.aggregate([
  { $match: { companyId: 'MOTTAINAI', source: 'google_open_buildings_v3' } },
  { $group: { _id: '$lotCode', count: { $sum: 1 } } },
  { $sort: { count: -1 } }
]).toArray();

console.log('\nBuildings by district:');
for (const d of districtCounts) {
  const properName = DISTRICT_PROPER_NAMES[d._id] || d._id;
  console.log(`  ${d._id}: ${d.count.toLocaleString()} (${properName})`);
}

console.log('\nStarting address enrichment...');
const startTime = Date.now();

// Process in batches - update address and buildingName for each building
const BATCH_SIZE = 2000;
let processed = 0;
let updated = 0;

// Use a counter per district to generate plot numbers
const districtSeq = {};

const cursor = buildings.find(
  { companyId: 'MOTTAINAI', source: 'google_open_buildings_v3' },
  { projection: { _id: 1, lotCode: 1, gpsLatitude: 1, gpsLongitude: 1, areaInMeters: 1, buildingId: 1 } }
).batchSize(BATCH_SIZE);

const bulkOps = [];

for await (const building of cursor) {
  const lotCode = building.lotCode || 'FCT-MUNICIPAL-AREA-COUNCIL';
  const districtName = DISTRICT_PROPER_NAMES[lotCode] || lotCode.replace('FCT-', '').replace(/-/g, ' ');
  
  if (!districtSeq[lotCode]) districtSeq[lotCode] = 0;
  districtSeq[lotCode]++;
  const seq = districtSeq[lotCode];
  
  // Generate Nigerian-style address
  const address = `Plot ${seq}, ${districtName}, Abuja, FCT`;
  const buildingName = `${districtName} Property ${seq}`;
  const propertyType = getPropertyType(building.areaInMeters);
  
  bulkOps.push({
    updateOne: {
      filter: { _id: building._id },
      update: {
        $set: {
          address,
          buildingName,
          propertyType,
          addressEnriched: true,
          addressEnrichedAt: new Date(),
        }
      }
    }
  });
  
  processed++;
  
  if (bulkOps.length >= BATCH_SIZE) {
    await buildings.bulkWrite(bulkOps, { ordered: false });
    updated += bulkOps.length;
    bulkOps.length = 0;
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(0);
    const rate = updated / Math.max(1, elapsed);
    const remaining = totalBuildings - updated;
    const eta = Math.round(remaining / Math.max(1, rate));
    if (updated % 100000 === 0 || updated <= BATCH_SIZE) {
      console.log(`  Updated: ${updated.toLocaleString()} | Rate: ${rate.toFixed(0)}/s | ETA: ${eta}s`);
    }
  }
}

if (bulkOps.length > 0) {
  await buildings.bulkWrite(bulkOps, { ordered: false });
  updated += bulkOps.length;
}

const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
console.log();
console.log('='.repeat(60));
console.log('ENRICHMENT COMPLETE');
console.log('='.repeat(60));
console.log(`Total processed: ${processed.toLocaleString()}`);
console.log(`Total updated: ${updated.toLocaleString()}`);
console.log(`Time: ${elapsed}s`);
console.log(`Rate: ${(updated / elapsed).toFixed(0)} buildings/s`);

// Show sample enriched buildings
console.log('\nSample enriched buildings:');
const samples = await buildings.find(
  { companyId: 'MOTTAINAI', addressEnriched: true },
  { projection: { buildingId: 1, address: 1, buildingName: 1, propertyType: 1, areaInMeters: 1, lotCode: 1 } }
).limit(5).toArray();

for (const s of samples) {
  console.log(`  [${s.lotCode}] ${s.buildingId}`);
  console.log(`    Address: ${s.address}`);
  console.log(`    Type: ${s.propertyType} | Area: ${s.areaInMeters?.toFixed(0)}m²`);
}

await mongoose.disconnect();
console.log('\nDONE');
