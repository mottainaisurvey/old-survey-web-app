import ZohoToken from './src/Models/zohoToken.js';
import axios from 'axios';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();

const ZOHO_CLIENT_ID = process.env.ZOHO_CLIENT_ID;
const ZOHO_CLIENT_SECRET = process.env.ZOHO_CLIENT_SECRET;

/**
 * Proactively refresh Zoho token BEFORE it expires
 * Runs every 50 minutes via cron to ensure token is always valid
 * Tokens expire after 1 hour (3600 seconds), so we refresh at 50 minutes
 */
async function refreshTokenProactively() {
    try {
        console.log(`[ZohoRefresh] ${new Date().toISOString()} - Checking token status...`);
        
        // Connect to MongoDB
        await mongoose.connect(process.env.MONGODB_URI);
        
        // Get the most recent token
        const tokenRecord = await ZohoToken.findOne().sort({ createdAt: -1 });
        
        if (!tokenRecord) {
            console.error('[ZohoRefresh] ❌ No token found! Please authorize at /zoho/authorize');
            process.exit(1);
        }
        
        // Check if refresh_token is valid
        if (!tokenRecord.refresh_token || tokenRecord.refresh_token === 'self_client_no_refresh') {
            console.error('[ZohoRefresh] ❌ No valid refresh_token! Please re-authorize at /zoho/authorize');
            process.exit(1);
        }
        
        // Calculate token age and time until expiry
        const tokenAge = (Date.now() - tokenRecord.createdAt.getTime()) / 1000; // seconds
        const expiresIn = tokenRecord.expires_in; // 3600 seconds (1 hour)
        const timeUntilExpiry = expiresIn - tokenAge; // seconds
        const minutesUntilExpiry = timeUntilExpiry / 60;
        
        console.log(`[ZohoRefresh] Token age: ${(tokenAge / 60).toFixed(2)} minutes`);
        console.log(`[ZohoRefresh] Token expires in: ${minutesUntilExpiry.toFixed(2)} minutes`);
        
        // Refresh if token expires within 10 minutes OR is already expired
        if (timeUntilExpiry > 600) {
            console.log('[ZohoRefresh] ✅ Token is still fresh (expires in more than 10 minutes), no refresh needed');
            await mongoose.connection.close();
            process.exit(0);
        }
        
        console.log('[ZohoRefresh] ⚠️  Token expires soon or is expired, refreshing...');
        
        // Refresh the token
        const url = `https://accounts.zoho.com/oauth/v2/token`;
        const params = new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: ZOHO_CLIENT_ID,
            client_secret: ZOHO_CLIENT_SECRET,
            refresh_token: tokenRecord.refresh_token
        });
        
        console.log('[ZohoRefresh] Calling Zoho OAuth API...');
        const response = await axios.post(url, params.toString(), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
        
        console.log('[ZohoRefresh] ✅ Token refreshed successfully!');
        console.log(`[ZohoRefresh] New token expires in: ${response.data.expires_in} seconds`);
        
        // Update the token in database
        const updatedToken = {
            access_token: response.data.access_token,
            expires_in: response.data.expires_in,
            api_domain: response.data.api_domain,
            token_type: response.data.token_type,
            // Keep the same refresh_token (Zoho doesn't return a new one on refresh)
            refresh_token: tokenRecord.refresh_token,
            createdAt: new Date()
        };
        
        // Delete old token and insert new one
        await ZohoToken.deleteMany({});
        await ZohoToken.create(updatedToken);
        
        console.log('[ZohoRefresh] ✅ Token updated in database');
        console.log(`[ZohoRefresh] Next refresh will be in 50 minutes`);
        
        await mongoose.connection.close();
        process.exit(0);
        
    } catch (error) {
        console.error('[ZohoRefresh] ❌ Error refreshing token:', error.message);
        
        if (error.response) {
            console.error('[ZohoRefresh] API Error:', error.response.data);
        }
        
        // Don't exit with error code to prevent cron spam
        // Just log the error and let the next run try again
        if (mongoose.connection.readyState === 1) {
            await mongoose.connection.close();
        }
        process.exit(0);
    }
}

refreshTokenProactively();
