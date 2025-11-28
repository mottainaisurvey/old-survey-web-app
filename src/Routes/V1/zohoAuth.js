import express from 'express';
import axios from 'axios';
import ZohoToken from '../../Models/zohoToken.js';

const zohoAuthRouter = express.Router();

// IMPORTANT: Read environment variables dynamically inside route handlers
// This ensures we get the latest values set in server.js

/**
 * Step 1: Redirect user to Zoho authorization page
 * Visit this URL in browser to start OAuth flow
 */
zohoAuthRouter.get('/authorize', (req, res) => {
    // Read env vars dynamically
    const ZOHO_CLIENT_ID = process.env.ZOHO_CLIENT_ID;
    const ZOHO_REDIRECT_URI = process.env.ZOHO_REDIRECT_URI;
    
    if (!ZOHO_CLIENT_ID || !ZOHO_REDIRECT_URI) {
        return res.status(500).send({
            error: 'Zoho OAuth not configured',
            message: 'Please set ZOHO_CLIENT_ID and ZOHO_REDIRECT_URI environment variables'
        });
    }

    const scope = 'ZohoBooks.fullaccess.all';
    const authUrl = `https://accounts.zoho.com/oauth/v2/auth?scope=${scope}&client_id=${ZOHO_CLIENT_ID}&response_type=code&redirect_uri=${encodeURIComponent(ZOHO_REDIRECT_URI)}&access_type=offline`;
    
    console.log('[Zoho] Redirecting to authorization URL with Client ID:', ZOHO_CLIENT_ID);
    console.log('[Zoho] Redirect URI:', ZOHO_REDIRECT_URI);
    res.redirect(authUrl);
});

/**
 * Step 2: Handle OAuth callback from Zoho
 * Zoho redirects here with authorization code
 */
zohoAuthRouter.get('/callback', async (req, res) => {
    const { code } = req.query;
    
    // Read env vars dynamically
    const ZOHO_CLIENT_ID = process.env.ZOHO_CLIENT_ID;
    const ZOHO_CLIENT_SECRET = process.env.ZOHO_CLIENT_SECRET;
    const ZOHO_REDIRECT_URI = process.env.ZOHO_REDIRECT_URI;
    const ZOHO_ORGANIZATION_ID = process.env.ZOHO_ORGANIZATION_ID;
    
    if (!code) {
        return res.status(400).send({
            error: 'No authorization code received',
            message: 'OAuth flow failed or was cancelled'
        });
    }

    try {
        console.log('[Zoho] Received authorization code, exchanging for access token...');
        
        // Exchange authorization code for access token
        const tokenUrl = 'https://accounts.zoho.com/oauth/v2/token';
        const params = new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: ZOHO_CLIENT_ID,
            client_secret: ZOHO_CLIENT_SECRET,
            redirect_uri: ZOHO_REDIRECT_URI,
            code: code
        });

        const response = await axios.post(tokenUrl, params, {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded'
            }
        });

        console.log('[Zoho] Token response:', JSON.stringify(response.data, null, 2));

        const { access_token, refresh_token, expires_in, token_type } = response.data;
        
        if (!access_token) {
            throw new Error(`No access_token in response. Full response: ${JSON.stringify(response.data)}`);
        }

        // For Self Client, refresh_token might not be provided initially
        // We'll use a placeholder and update it later if needed
        const tokenData = {
            access_token,
            refresh_token: refresh_token || 'self_client_no_refresh',
            expires_in: expires_in || 3600,
            token_type: token_type || 'Bearer',
            createdAt: new Date()
        };

        console.log('[Zoho] Saving token to database...');
        console.log('[Zoho] Token data to save:', JSON.stringify(tokenData, null, 2));
        
        // Save token to database
        try {
            const savedToken = await ZohoToken.create(tokenData);
            console.log('[Zoho] Token saved successfully with ID:', savedToken._id);
            console.log('[Zoho] Saved token:', JSON.stringify(savedToken, null, 2));
            
            // Verify the token was actually saved
            const verifyToken = await ZohoToken.findById(savedToken._id);
            if (verifyToken) {
                console.log('[Zoho] Token verified in database');
            } else {
                console.error('[Zoho] WARNING: Token not found after save!');
            }
        } catch (saveError) {
            console.error('[Zoho] Error saving token to database:', saveError);
            throw saveError;
        }

        console.log('[Zoho] Access token saved successfully');

        res.send({
            success: true,
            message: 'Zoho Books authorization successful!',
            details: {
                token_type,
                expires_in,
                organization_id: ZOHO_ORGANIZATION_ID
            }
        });
    } catch (error) {
        console.error('[Zoho] Token exchange failed:', error.response?.data || error.message);
        console.error('[Zoho] Full error:', error);
        res.status(500).send({
            error: 'Failed to exchange authorization code for token',
            details: error.response?.data || error.message
        });
    }
});

/**
 * Check current Zoho token status
 */
zohoAuthRouter.get('/status', async (req, res) => {
    // Read env vars dynamically
    const ZOHO_ORGANIZATION_ID = process.env.ZOHO_ORGANIZATION_ID;
    
    try {
        const tokenRecord = await ZohoToken.findOne().sort({ createdAt: -1 });
        
        if (!tokenRecord) {
            return res.send({
                authorized: false,
                message: 'No Zoho token found. Please authorize at /zoho/authorize'
            });
        }

        const expiresAt = new Date(tokenRecord.createdAt.getTime() + tokenRecord.expires_in * 1000);
        const now = new Date();
        const isExpired = now >= expiresAt;

        res.send({
            authorized: true,
            token_created: tokenRecord.createdAt,
            expires_at: expiresAt,
            is_expired: isExpired,
            organization_id: ZOHO_ORGANIZATION_ID,
            message: isExpired ? 'Token expired, will auto-refresh on next use' : 'Token is valid'
        });
    } catch (error) {
        res.status(500).send({
            error: 'Failed to check token status',
            details: error.message
        });
    }
});

export default zohoAuthRouter;
