import mongoose from 'mongoose';

const MONGODB_URI = 'mongodb://localhost:27017/arcgis';

async function main() {
  await mongoose.connect(MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });
  const db = mongoose.connection.db;

  // Issue 1: Check assignedLots on all users
  console.log('=== ISSUE 1: assignedLots audit ===');
  const allUsers = await db.collection('users').find(
    {},
    { projection: { email: 1, username: 1, role: 1, assignedLots: 1, companyId: 1, isActive: 1 } }
  ).toArray();

  const withLots = allUsers.filter(u => u.assignedLots && u.assignedLots.length > 0);
  const withoutLots = allUsers.filter(u => !u.assignedLots || u.assignedLots.length === 0);
  const activeWithCompany = allUsers.filter(u => u.companyId && (!u.assignedLots || u.assignedLots.length === 0));

  console.log(`Total users: ${allUsers.length}`);
  console.log(`Users WITH assignedLots: ${withLots.length}`);
  console.log(`Users WITHOUT assignedLots: ${withoutLots.length}`);
  console.log(`\nUsers WITH assignedLots:`);
  withLots.forEach(u => console.log(`  ${u.email} (${u.companyId}): ${JSON.stringify(u.assignedLots)}`));
  
  console.log(`\nUsers with companyId but NO assignedLots:`);
  activeWithCompany.forEach(u => console.log(`  ${u.email} (${u.companyId}) role=${u.role}`));

  // Check lots collection
  console.log('\n=== Available lots in database ===');
  const lots = await db.collection('lots').find({}, { projection: { lotCode: 1, lotName: 1, companyId: 1, isActive: 1 } }).toArray();
  console.log(`Total lots: ${lots.length}`);
  lots.forEach(l => console.log(`  ${l.lotCode} - ${l.lotName} (${l.companyId}) active=${l.isActive}`));

  // Check companies
  console.log('\n=== Companies ===');
  const companies = await db.collection('companies').find({}, { projection: { companyId: 1, companyName: 1, isActive: 1 } }).toArray();
  companies.forEach(c => console.log(`  ${c.companyId} - ${c.companyName} active=${c.isActive}`));

  // Issue 2: Check logout endpoint
  console.log('\n=== ISSUE 2: Logout endpoint check ===');
  // Check if tokenBlacklist collection exists
  const collections = await db.listCollections().toArray();
  const blacklistExists = collections.some(c => c.name === 'tokenblacklists' || c.name === 'tokenBlacklists' || c.name === 'blacklist');
  console.log(`Token blacklist collection exists: ${blacklistExists}`);
  console.log(`Collections: ${collections.map(c => c.name).join(', ')}`);

  await mongoose.disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });
