#!/usr/bin/env node
/**
 * Automatic Zoho token refresh script
 * Run this every 30 minutes via cron to keep the token fresh
 */
import { MongoClient } from 'mongodb';
import https from 'https';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/arcgis';
const ZOHO_CLIENT_ID = '1000.777ALMBZC841BBH2OUYJ9HU4J66VVK';
const ZOHO_CLIENT_SECRET = '7ec783f8c19aff7e75e860d5baf233dcca846afe13';

// Helper: Make HTTPS POST request
function makePostRequest(url, formData) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const postData = formData.toString();
    
    const reqOptions = {
      hostname: urlObj.hostname,
      path: urlObj.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData)
      }
    };
    
    const req = https.request(reqOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve(parsed);
        } catch (e) {
          resolve(data);
        }
      });
    });
    
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

// Refresh Zoho token
async function refreshToken() {
  const client = new MongoClient(MONGODB_URI);
  
  try {
    console.log(`[${new Date().toISOString()}] Starting Zoho token refresh...`);
    
    await client.connect();
    const db = client.db('arcgis');
    
    // Get current token
    const currentToken = await db.collection('zohotokens').findOne({}, { sort: { createdAt: -1 } });
    
    if (!currentToken || !currentToken.refresh_token) {
      console.error('[ERROR] No refresh token found in database');
      return false;
    }
    
    // Check if token is still valid (expires in 1 hour)
    const tokenAge = Date.now() - new Date(currentToken.createdAt).getTime();
    const tokenAgeMinutes = Math.floor(tokenAge / (1000 * 60));
    
    console.log(`[INFO] Current token age: ${tokenAgeMinutes} minutes`);
    
    if (tokenAgeMinutes < 30) {
      console.log('[INFO] Token is still fresh, no refresh needed');
      return true;
    }
    
    // Refresh the token
    console.log('[INFO] Refreshing token...');
    
    const params = new URLSearchParams({
      refresh_token: currentToken.refresh_token,
      client_id: ZOHO_CLIENT_ID,
      client_secret: ZOHO_CLIENT_SECRET,
      grant_type: 'refresh_token'
    });
    
    const response = await makePostRequest(
      'https://accounts.zoho.com/oauth/v2/token',
      params
    );
    
    if (response.access_token) {
      // Save new token
      await db.collection('zohotokens').insertOne({
        access_token: response.access_token,
        refresh_token: currentToken.refresh_token, // Reuse the same refresh token
        expires_in: response.expires_in || 3600,
        token_type: response.token_type || 'Bearer',
        createdAt: new Date()
      });
      
      console.log('[SUCCESS] Token refreshed successfully');
      return true;
    } else {
      console.error('[ERROR] Token refresh failed:', response);
      return false;
    }
    
  } catch (error) {
    console.error('[ERROR] Token refresh error:', error.message);
    return false;
  } finally {
    await client.close();
  }
}

// Run
refreshToken().then(success => {
  process.exit(success ? 0 : 1);
});
