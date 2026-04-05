
import mongoose from 'mongoose';
const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';
async function main() {
  await mongoose.connect(MONGODB_URI);
  const db = mongoose.connection.db;
  const allUsers = await db.collection('users').find({},{projection:{email:1,username:1,role:1,assignedLots:1,companyId:1,isActive:1}}).toArray();
  const withLots = allUsers.filter(u => u.assignedLots && u.assignedLots.length > 0);
  const withCompanyNoLots = allUsers.filter(u => u.companyId && (!u.assignedLots || u.assignedLots.length === 0));
  console.log('USERS_WITH_LOTS:' + withLots.length);
  withLots.forEach(u => console.log('HAS_LOTS:' + u.email + '|' + u.companyId + '|' + JSON.stringify(u.assignedLots)));
  console.log('USERS_WITH_COMPANY_NO_LOTS:' + withCompanyNoLots.length);
  withCompanyNoLots.forEach(u => console.log('NEEDS_LOTS:' + u.email + '|' + u.companyId + '|' + u.role));
  const lots = await db.collection('lots').find({},{projection:{lotCode:1,lotName:1,companyId:1,isActive:1}}).toArray();
  console.log('TOTAL_LOTS:' + lots.length);
  lots.forEach(l => console.log('LOT:' + l.lotCode + '|' + l.lotName + '|' + l.companyId + '|active=' + l.isActive));
  const companies = await db.collection('companies').find({},{projection:{companyId:1,companyName:1,isActive:1}}).toArray();
  companies.forEach(c => console.log('COMPANY:' + c.companyId + '|' + c.companyName + '|active=' + c.isActive));
  const colls = await db.listCollections().toArray();
  console.log('COLLECTIONS:' + colls.map(c=>c.name).join(','));
  await mongoose.disconnect();
}
main().catch(e => { console.error('ERROR:' + e.message); process.exit(1); });
