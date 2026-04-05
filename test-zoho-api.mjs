// Test Zoho API Connection
// Purpose: Verify Zoho token is working before backfill
// Date: December 1, 2025

import mongoose from 'mongoose';
import axios from 'axios';

// MongoDB connection
const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';

// Zoho configuration
const ZOHO_ORGANIZATION_ID = process.env.ZOHO_ORGANIZATION_ID || '854644244';
const ZOHO_BASE_URL = process.env.ZOHO_BASE_URL || 'https://www.zohoapis.com/books/v3';

// Token schema
const ZohoTokenSchema = new mongoose.Schema({
    access_token: String,
    refresh_token: String,
    expires_in: Number,
    expires_at: Date,
    token_type: String,
    createdAt: Date,
    updatedAt: Date
});

const ZohoToken = mongoose.model('ZohoToken', ZohoTokenSchema, 'zohotokens');

async function testZohoAPI() {
    try {
        console.log('=== TESTING ZOHO API CONNECTION ===\n');
        
        // Connect to MongoDB
        await mongoose.connect(MONGODB_URI);
        console.log('✅ Connected to MongoDB\n');
        
        // Get current token
        const token = await ZohoToken.find().sort({ createdAt: -1 }).limit(1).exec();
        if (!token || token.length === 0) {
            console.error('❌ No Zoho token found');
            process.exit(1);
        }
        
        const tokenData = token[0];
        console.log('Token info:');
        console.log(`  Access token: ***${tokenData.access_token.substring(tokenData.access_token.length - 10)}`);
        console.log(`  Created: ${tokenData.createdAt}`);
        console.log(`  Expires at: ${tokenData.expires_at || 'Not set'}\n`);
        
        // Test API call: Get organization info
        console.log('Testing API call: Get organization info...');
        const headers = {
            'Authorization': `Zoho-oauthtoken ${tokenData.access_token}`,
            'Content-Type': 'application/json'
        };
        
        const orgUrl = `${ZOHO_BASE_URL}/organizations/${ZOHO_ORGANIZATION_ID}`;
        const response = await axios.get(orgUrl, { headers });
        
        if (response.data && response.data.organization) {
            console.log('✅ API call successful!\n');
            console.log('Organization details:');
            console.log(`  Name: ${response.data.organization.name}`);
            console.log(`  Email: ${response.data.organization.email}`);
            console.log(`  Currency: ${response.data.organization.currency_code}`);
            console.log(`  Organization ID: ${response.data.organization.organization_id}\n`);
            
            // Test API call: List contacts (first 5)
            console.log('Testing API call: List contacts...');
            const contactsUrl = `${ZOHO_BASE_URL}/contacts?organization_id=${ZOHO_ORGANIZATION_ID}&per_page=5`;
            const contactsResponse = await axios.get(contactsUrl, { headers });
            
            if (contactsResponse.data && contactsResponse.data.contacts) {
                console.log(`✅ Found ${contactsResponse.data.contacts.length} contacts\n`);
                
                contactsResponse.data.contacts.forEach((contact, index) => {
                    console.log(`  ${index + 1}. ${contact.contact_name} (${contact.email})`);
                });
                
                console.log('\n✅ Zoho API is working correctly!');
                console.log('✅ Ready to run backfill script\n');
            }
        }
        
        await mongoose.disconnect();
        process.exit(0);
        
    } catch (error) {
        console.error('\n❌ Zoho API test failed:', error.response?.data || error.message);
        
        if (error.response?.status === 401) {
            console.log('\n⚠️ Token is invalid or expired. Please reauthorize at:');
            console.log('https://upwork.kowope.xyz/zoho/authorize\n');
        }
        
        await mongoose.disconnect();
        process.exit(1);
    }
}

testZohoAPI();
