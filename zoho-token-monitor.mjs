#!/usr/bin/env node

/**
 * Proactive Zoho Token Monitoring Script
 * 
 * This script monitors the Zoho OAuth token and proactively refreshes it
 * before it expires. It should be run as a cron job every 30 minutes.
 * 
 * Features:
 * - Checks token expiration
 * - Refreshes token if expiring in < 10 minutes
 * - Sends alerts if refresh fails
 * - Logs all activities
 * 
 * Usage: node zoho-token-monitor.mjs
 * Cron: (every 30 minutes) /usr/bin/node /path/to/zoho-token-monitor.mjs >> /var/log/zoho-monitor.log 2>&1
 */

import mongoose from 'mongoose';
import axios from 'axios';
import ZohoToken from './src/Models/zohoToken.js';

// Configuration
const REFRESH_THRESHOLD_MINUTES = 10; // Refresh if token expires in < 10 minutes
const ZOHO_CLIENT_ID = process.env.ZOHO_CLIENT_ID;
const ZOHO_CLIENT_SECRET = process.env.ZOHO_CLIENT_SECRET;

/**
 * Get current token status
 */
async function getTokenStatus() {
    const tokenRecord = await ZohoToken.findOne().sort({ createdAt: -1 });
    
    if (!tokenRecord) {
        return {
            exists: false,
            error: 'No token found in database'
        };
    }

    // Calculate expiration
    let expiresAt;
    if (tokenRecord.expires_at) {
        expiresAt = new Date(tokenRecord.expires_at);
    } else {
        expiresAt = new Date(tokenRecord.createdAt.getTime() + (tokenRecord.expires_in - 300) * 1000);
    }

    const now = new Date();
    const minutesUntilExpiry = Math.floor((expiresAt - now) / 1000 / 60);
    const isExpired = now >= expiresAt;
    const needsRefresh = minutesUntilExpiry < REFRESH_THRESHOLD_MINUTES;

    return {
        exists: true,
        tokenId: tokenRecord._id,
        createdAt: tokenRecord.createdAt,
        expiresAt,
        minutesUntilExpiry,
        isExpired,
        needsRefresh,
        refreshToken: tokenRecord.refresh_token
    };
}

/**
 * Refresh the access token
 */
async function refreshAccessToken(refreshToken) {
    try {
        console.log('🔄 Refreshing Zoho access token...');
        
        const url = 'https://accounts.zoho.com/oauth/v2/token';
        const params = new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: ZOHO_CLIENT_ID,
            client_secret: ZOHO_CLIENT_SECRET,
            refresh_token: refreshToken
        });

        const response = await axios.post(url, params, {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded'
            }
        });

        // Calculate expiration timestamp
        const expiresIn = response.data.expires_in || 3600;
        const expiresAt = new Date(Date.now() + expiresIn * 1000);

        // Save new token to database
        const newToken = await ZohoToken.create({
            access_token: response.data.access_token,
            refresh_token: refreshToken,
            expires_in: expiresIn,
            expires_at: expiresAt,
            token_type: response.data.token_type || 'Bearer',
            createdAt: new Date(),
            updatedAt: new Date()
        });

        console.log('✅ Token refreshed successfully');
        console.log(`   New Token ID: ${newToken._id}`);
        console.log(`   Expires At: ${expiresAt.toISOString()}`);
        console.log(`   Expires In: ${Math.floor(expiresIn / 60)} minutes`);

        return {
            success: true,
            tokenId: newToken._id,
            expiresAt
        };

    } catch (error) {
        console.error('❌ Failed to refresh token:', error.response?.data || error.message);
        return {
            success: false,
            error: error.response?.data || error.message
        };
    }
}

/**
 * Test token validity by making a simple API call
 */
async function testTokenValidity(accessToken) {
    try {
        const url = `${process.env.ZOHO_BASE_URL || 'https://www.zohoapis.com/books/v3'}/contacts`;
        const response = await axios.get(url, {
            params: {
                organization_id: process.env.ZOHO_ORGANIZATION_ID,
                per_page: 1
            },
            headers: {
                'Authorization': `Zoho-oauthtoken ${accessToken}`,
                'Content-Type': 'application/json'
            }
        });

        return response.data.code === 0;
    } catch (error) {
        console.error('❌ Token validation failed:', error.response?.data || error.message);
        return false;
    }
}

/**
 * Send alert (placeholder for future email/notification integration)
 */
function sendAlert(subject, message) {
    console.log('\n' + '='.repeat(60));
    console.log(`🚨 ALERT: ${subject}`);
    console.log('='.repeat(60));
    console.log(message);
    console.log('='.repeat(60) + '\n');
    
    // TODO: Integrate with email/notification system
    // await notifyOwner({ title: subject, content: message });
}

/**
 * Main monitoring function
 */
async function main() {
    const timestamp = new Date().toISOString();
    console.log('\n' + '='.repeat(60));
    console.log(`🔍 Zoho Token Monitor - ${timestamp}`);
    console.log('='.repeat(60));

    try {
        // Connect to MongoDB
        await mongoose.connect('mongodb://127.0.0.1:27017/arcgis');

        // Check token status
        console.log('\n📊 Checking token status...');
        const status = await getTokenStatus();

        if (!status.exists) {
            sendAlert('No Zoho Token Found', status.error + '\n\nPlease authorize at /zoho/authorize');
            process.exit(1);
        }

        console.log(`   Token ID: ${status.tokenId}`);
        console.log(`   Created: ${status.createdAt.toISOString()}`);
        console.log(`   Expires: ${status.expiresAt.toISOString()}`);
        console.log(`   Time Until Expiry: ${status.minutesUntilExpiry} minutes`);

        // Check if expired
        if (status.isExpired) {
            console.log('\n⚠️  Token is EXPIRED!');
            const refreshResult = await refreshAccessToken(status.refreshToken);
            
            if (!refreshResult.success) {
                sendAlert(
                    'Zoho Token Refresh Failed',
                    `Token is expired and refresh failed!\n\nError: ${refreshResult.error}\n\nManual reauthorization required at /zoho/authorize`
                );
                process.exit(1);
            }
        }
        // Check if needs refresh
        else if (status.needsRefresh) {
            console.log(`\n⚠️  Token expires in ${status.minutesUntilExpiry} minutes (threshold: ${REFRESH_THRESHOLD_MINUTES} minutes)`);
            console.log('   Proactively refreshing token...');
            
            const refreshResult = await refreshAccessToken(status.refreshToken);
            
            if (!refreshResult.success) {
                sendAlert(
                    'Zoho Token Refresh Failed',
                    `Proactive refresh failed!\n\nError: ${refreshResult.error}\n\nToken expires in ${status.minutesUntilExpiry} minutes.\nManual reauthorization may be required at /zoho/authorize`
                );
                process.exit(1);
            }
        }
        // Token is healthy
        else {
            console.log(`\n✅ Token is healthy (expires in ${status.minutesUntilExpiry} minutes)`);
            
            // Optional: Test token validity
            const tokenRecord = await ZohoToken.findOne().sort({ createdAt: -1 });
            console.log('\n🧪 Testing token validity...');
            const isValid = await testTokenValidity(tokenRecord.access_token);
            
            if (isValid) {
                console.log('✅ Token is valid and working');
            } else {
                console.log('⚠️  Token validation failed - may need refresh');
                const refreshResult = await refreshAccessToken(status.refreshToken);
                
                if (!refreshResult.success) {
                    sendAlert(
                        'Zoho Token Invalid',
                        `Token validation failed and refresh failed!\n\nError: ${refreshResult.error}\n\nManual reauthorization required at /zoho/authorize`
                    );
                    process.exit(1);
                }
            }
        }

        console.log('\n✅ Monitoring complete');

    } catch (error) {
        console.error('\n❌ Fatal Error:', error);
        sendAlert(
            'Zoho Token Monitor Error',
            `Fatal error in monitoring script:\n\n${error.message}\n\nStack: ${error.stack}`
        );
        process.exit(1);
    } finally {
        await mongoose.disconnect();
    }

    console.log('='.repeat(60) + '\n');
}

// Run the monitor
main().catch(error => {
    console.error('Unhandled error:', error);
    process.exit(1);
});
