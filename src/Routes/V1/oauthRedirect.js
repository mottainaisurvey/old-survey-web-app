import express from 'express';

const oauthRedirectRouter = express.Router();

/**
 * OAuth callback redirect handler
 * Redirects /oauth to /zoho/callback to maintain compatibility
 * with the Zoho API Console redirect URI configuration
 */
oauthRedirectRouter.get('/', (req, res) => {
    // Forward all query parameters to the actual callback handler
    const queryString = new URLSearchParams(req.query).toString();
    const redirectUrl = `/zoho/callback${queryString ? '?' + queryString : ''}`;
    
    console.log('[OAuth] Redirecting /oauth to /zoho/callback');
    console.log('[OAuth] Query params:', req.query);
    
    res.redirect(redirectUrl);
});

export default oauthRedirectRouter;
