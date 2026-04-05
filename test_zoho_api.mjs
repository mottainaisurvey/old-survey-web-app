import axios from 'axios';
import mongoose from 'mongoose';

// MongoDB connection
await mongoose.connect('mongodb://127.0.0.1:27017/arcgis');

// Define ZohoToken schema
const zohoTokenSchema = new mongoose.Schema({
    access_token: String,
    refresh_token: String,
    expires_in: Number,
    expires_at: Date,
    token_type: String,
    createdAt: Date,
    updatedAt: Date
});

const ZohoToken = mongoose.model('ZohoToken', zohoTokenSchema, 'zohotokens');

async function testZohoAPI() {
    try {
        // Get the latest token
        const tokenRecord = await ZohoToken.findOne().sort({ createdAt: -1 });
        
        if (!tokenRecord) {
            console.log('❌ No token found');
            return;
        }
        
        console.log('✅ Token found:');
        console.log('  Created:', tokenRecord.createdAt);
        console.log('  Expires in:', tokenRecord.expires_in, 'seconds');
        console.log('  Token type:', tokenRecord.token_type);
        console.log('  Access token (first 20 chars):', tokenRecord.access_token.substring(0, 20) + '...');
        console.log('');
        
        // Test API call - get contacts
        const organizationId = '854644244';
        const baseUrl = 'https://www.zohoapis.com/books/v3';
        const url = `${baseUrl}/contacts?organization_id=${organizationId}&per_page=1`;
        
        console.log('🔍 Testing API call:');
        console.log('  URL:', url);
        console.log('');
        
        const response = await axios.get(url, {
            headers: {
                'Authorization': `Bearer ${tokenRecord.access_token}`,
                'Content-Type': 'application/json'
            }
        });
        
        console.log('✅ API call successful!');
        console.log('  Status:', response.status);
        console.log('  Contacts found:', response.data.contacts?.length || 0);
        
    } catch (error) {
        console.log('❌ API call failed:');
        console.log('  Status:', error.response?.status);
        console.log('  Error code:', error.response?.data?.code);
        console.log('  Error message:', error.response?.data?.message);
        console.log('  Full error:', JSON.stringify(error.response?.data, null, 2));
    } finally {
        await mongoose.disconnect();
    }
}

testZohoAPI();
