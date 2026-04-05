// Manual Zoho Token Refresh Script
// Run this on production server to manually refresh the Zoho token

import axios from 'axios';
import mongoose from 'mongoose';

// MongoDB connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/arcgis';

// Zoho OAuth credentials (from environment)
const ZOHO_CLIENT_ID = process.env.ZOHO_CLIENT_ID;
const ZOHO_CLIENT_SECRET = process.env.ZOHO_CLIENT_SECRET;

// Token schema
const ZohoTokenSchema = new mongoose.Schema({
    access_token: { type: String, required: true },
    refresh_token: { type: String, required: true },
    expires_in: { type: Number, default: 3600 },
    expires_at: { type: Date },
    token_type: { type: String, default: 'Bearer' },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
});

const ZohoToken = mongoose.model('ZohoToken', ZohoTokenSchema, 'zohotokens');

async function manualRefreshToken() {
    try {
        console.log('=== MANUAL ZOHO TOKEN REFRESH ===\n');
        
        // Connect to MongoDB
        await mongoose.connect(MONGODB_URI);
        console.log('✅ Connected to MongoDB\n');
        
        // Get current token
        const currentToken = await ZohoToken.findOne().sort({ createdAt: -1 });
        if (!currentToken) {
            console.error('❌ No Zoho token found in database');
            console.log('\nPlease visit https://upwork.kowope.xyz/zoho/authorize to authorize the app\n');
            process.exit(1);
        }
        
        console.log('Current token:');
        console.log(`  Access token: ***${currentToken.access_token.substring(currentToken.access_token.length - 10)}`);
        console.log(`  Refresh token: ***${currentToken.refresh_token.substring(currentToken.refresh_token.length - 10)}`);
        console.log(`  Created: ${currentToken.createdAt}`);
        console.log(`  Expires at: ${currentToken.expires_at || 'Not set'}\n`);
        
        // Attempt to refresh
        console.log('Attempting to refresh token...\n');
        
        const url = 'https://accounts.zoho.com/oauth/v2/token';
        const params = new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: ZOHO_CLIENT_ID,
            client_secret: ZOHO_CLIENT_SECRET,
            refresh_token: currentToken.refresh_token
        });
        
        const response = await axios.post(url, params, {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded'
            }
        });
        
        console.log('✅ Token refresh successful!\n');
        
        // Calculate expiration
        const expiresIn = response.data.expires_in || 3600;
        const expiresAt = new Date(Date.now() + expiresIn * 1000);
        
        // Save new token
        const newToken = await ZohoToken.create({
            access_token: response.data.access_token,
            refresh_token: currentToken.refresh_token, // Reuse refresh token
            expires_in: expiresIn,
            expires_at: expiresAt,
            token_type: response.data.token_type || 'Bearer',
            createdAt: new Date(),
            updatedAt: new Date()
        });
        
        console.log('New token saved:');
        console.log(`  Access token: ***${newToken.access_token.substring(newToken.access_token.length - 10)}`);
        console.log(`  Expires in: ${expiresIn} seconds (${Math.floor(expiresIn / 60)} minutes)`);
        console.log(`  Expires at: ${expiresAt}`);
        console.log('\n✅ Token refresh complete! Zoho API should work now.\n');
        
        await mongoose.disconnect();
        process.exit(0);
        
    } catch (error) {
        console.error('\n❌ Token refresh failed:', error.response?.data || error.message);
        
        if (error.response?.data?.error === 'invalid_grant') {
            console.log('\n⚠️ The refresh token is invalid or expired.');
            console.log('You need to manually reauthorize the app at:');
            console.log('https://upwork.kowope.xyz/zoho/authorize\n');
        }
        
        await mongoose.disconnect();
        process.exit(1);
    }
}

manualRefreshToken();
