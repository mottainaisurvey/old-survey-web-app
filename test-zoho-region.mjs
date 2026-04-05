import axios from 'axios';
import mongoose from 'mongoose';

const ZohoTokenSchema = new mongoose.Schema({ access_token: String });
const ZohoToken = mongoose.model('ZohoToken', ZohoTokenSchema, 'zohotokens');

await mongoose.connect('mongodb://127.0.0.1:27017/arcgis');
const token = await ZohoToken.find().sort({ createdAt: -1 }).limit(1).exec();
const accessToken = token[0].access_token;

const headers = { 'Authorization': `Zoho-oauthtoken ${accessToken}` };

// Try different regions
const regions = ['com', 'eu', 'in', 'com.au'];
for (const region of regions) {
  try {
    const url = `https://www.zohoapis.${region}/books/v3/organizations/854644244`;
    const res = await axios.get(url, { headers });
    console.log(`✅ Region: ${region}`);
    console.log(`   Name: ${res.data.organization.name}`);
    break;
  } catch (e) {
    console.log(`❌ Region: ${region} - ${e.response?.data?.message || e.message}`);
  }
}

await mongoose.disconnect();
process.exit(0);
