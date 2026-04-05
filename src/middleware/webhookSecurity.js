import crypto from 'crypto';

/**
 * Middleware to verify Paystack webhook signatures
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
export const verifyPaystackWebhook = (req, res, next) => {
    try {
        const secret = process.env.PAYSTACK_SECRET_KEY;
        
        if (!secret) {
            console.error('PAYSTACK_SECRET_KEY not configured');
            return res.status(500).send('Server configuration error');
        }
        
        // Get signature from header
        const signature = req.headers['x-paystack-signature'];
        
        if (!signature) {
            console.error('No Paystack signature in request');
            return res.status(401).send('Unauthorized: No signature');
        }
        
        // Compute expected signature
        const hash = crypto
            .createHmac('sha512', secret)
            .update(JSON.stringify(req.body))
            .digest('hex');
        
        // Compare signatures
        if (hash !== signature) {
            console.error('Invalid Paystack webhook signature');
            return res.status(401).send('Unauthorized: Invalid signature');
        }
        
        console.log('Paystack webhook signature verified');
        next();
    } catch (error) {
        console.error('Error verifying Paystack webhook:', error);
        return res.status(500).send('Webhook verification error');
    }
};

/**
 * Middleware to verify Survey123 webhook token
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
export const verifySurvey123Webhook = (req, res, next) => {
    try {
        const expectedToken = process.env.SURVEY123_WEBHOOK_TOKEN;
        
        if (!expectedToken) {
            console.error('SURVEY123_WEBHOOK_TOKEN not configured');
            return res.status(500).send('Server configuration error');
        }
        
        // Get token from header or query parameter
        const token = req.headers['authorization']?.replace('Bearer ', '') || 
                     req.query.token;
        
        if (!token) {
            console.error('No Survey123 token in request');
            return res.status(401).send('Unauthorized: No token');
        }
        
        // Compare tokens
        if (token !== expectedToken) {
            console.error('Invalid Survey123 webhook token');
            return res.status(401).send('Unauthorized: Invalid token');
        }
        
        console.log('Survey123 webhook token verified');
        next();
    } catch (error) {
        console.error('Error verifying Survey123 webhook:', error);
        return res.status(500).send('Webhook verification error');
    }
};

/**
 * Middleware to validate Survey123 webhook payload structure
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
export const validateSurvey123Payload = (req, res, next) => {
    try {
        const data = req.body;
        
        // Check basic structure
        if (!data || !data.feature || !data.feature.attributes) {
            console.error('Invalid Survey123 payload structure');
            return res.status(400).send('Invalid payload structure');
        }
        
        const formData = data.feature.attributes;
        
        // Validate required fields
        const requiredFields = [
            'full_name',
            'field_50', // email
            'phone_number',
            'building_id',
            'customer_type',
            'bin_type',
            'bin_qty_per_pickup'
        ];
        
        const missingFields = requiredFields.filter(field => !formData[field]);
        
        if (missingFields.length > 0) {
            console.error('Missing required fields:', missingFields);
            return res.status(400).json({
                error: 'Missing required fields',
                fields: missingFields
            });
        }
        
        // Validate email format
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(formData.field_50)) {
            console.error('Invalid email format:', formData.field_50);
            return res.status(400).send('Invalid email format');
        }
        
        // Validate customer type
        if (!['residential', 'commercial'].includes(formData.customer_type)) {
            console.error('Invalid customer type:', formData.customer_type);
            return res.status(400).send('Invalid customer type');
        }
        
        // Validate quantity
        const quantity = parseInt(formData.bin_qty_per_pickup);
        if (isNaN(quantity) || quantity < 1 || quantity > 100) {
            console.error('Invalid quantity:', formData.bin_qty_per_pickup);
            return res.status(400).send('Invalid quantity');
        }
        
        console.log('Survey123 payload validated successfully');
        next();
    } catch (error) {
        console.error('Error validating Survey123 payload:', error);
        return res.status(500).send('Payload validation error');
    }
};

/**
 * Rate limiting middleware (simple in-memory implementation)
 * For production, use Redis-backed rate limiting
 */
const requestCounts = new Map();

export const rateLimitWebhook = (maxRequests = 10, windowMs = 60000) => {
    return (req, res, next) => {
        const ip = req.ip || req.connection.remoteAddress;
        const now = Date.now();
        
        // Clean up old entries
        for (const [key, value] of requestCounts.entries()) {
            if (now - value.resetTime > windowMs) {
                requestCounts.delete(key);
            }
        }
        
        // Get or create entry for this IP
        let entry = requestCounts.get(ip);
        if (!entry) {
            entry = { count: 0, resetTime: now };
            requestCounts.set(ip, entry);
        }
        
        // Reset if window has passed
        if (now - entry.resetTime > windowMs) {
            entry.count = 0;
            entry.resetTime = now;
        }
        
        // Check limit
        if (entry.count >= maxRequests) {
            console.warn(`Rate limit exceeded for IP: ${ip}`);
            return res.status(429).send('Too many requests');
        }
        
        // Increment count
        entry.count++;
        next();
    };
};
