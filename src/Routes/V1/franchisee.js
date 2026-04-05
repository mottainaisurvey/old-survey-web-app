import express from 'express';
import Company from '../../Models/company.js';
import MonthlyBillData from '../../Models/monthlyBillData.js';
import CustomerData from '../../Models/customerData.js';
import FormSubmission from '../../Models/formSubmission.js';
import jwt from 'jsonwebtoken';

const franchiseeRouter = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

/**
 * Middleware to verify franchisee JWT token
 */
const verifyFranchiseeToken = async (req, res, next) => {
    try {
        const token = req.headers.authorization?.replace('Bearer ', '');
        
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }
        
        const decoded = jwt.verify(token, JWT_SECRET);
        const company = await Company.findById(decoded.companyId);
        
        if (!company) {
            return res.status(401).json({ error: 'Invalid token' });
        }
        
        req.company = company;
        req.splitCodes = company.operationalLots.flatMap(lot => {
            const match = lot.paytWebhook?.match(/SPL_[a-zA-Z0-9]+/g) || [];
            return match;
        });
        
        next();
    } catch (error) {
        console.error('[Franchisee Auth] Token verification failed:', error.message);
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
};

/**
 * Login with company PIN
 */
franchiseeRouter.post('/login', async (req, res) => {
    try {
        const { companyId, pin } = req.body;
        
        if (!companyId || !pin) {
            return res.status(400).json({ error: 'Company ID and PIN required' });
        }
        
        const company = await Company.findOne({ companyId: companyId });
        
        if (!company) {
            return res.status(404).json({ error: 'Company not found' });
        }
        
        if (company.pin !== pin) {
            return res.status(401).json({ error: 'Invalid PIN' });
        }
        
        // Generate JWT token
        const token = jwt.sign(
            { companyId: company._id, companyName: company.companyName },
            JWT_SECRET,
            { expiresIn: '24h' }
        );
        
        console.log(`[Franchisee] Login successful: ${company.companyName}`);
        
        res.json({
            success: true,
            token,
            company: {
                id: company._id,
                companyId: company.companyId,
                companyName: company.companyName,
                operationalLots: company.operationalLots.length
            }
        });
    } catch (error) {
        console.error('[Franchisee] Login error:', error);
        res.status(500).json({ error: 'Login failed' });
    }
});

/**
 * Get company dashboard stats
 */
franchiseeRouter.get('/stats', verifyFranchiseeToken, async (req, res) => {
    try {
        const { splitCodes } = req;
        
        // Total pickups
        const totalPickups = await MonthlyBillData.countDocuments({ 
            splitCode: { $in: splitCodes } 
        });
        
        // Total revenue
        const revenueResult = await MonthlyBillData.aggregate([
            { $match: { splitCode: { $in: splitCodes } } },
            { $group: { _id: null, total: { $sum: '$amount' } } }
        ]);
        const totalRevenue = revenueResult[0]?.total || 0;
        
        // Total customers
        const customerBuildings = await MonthlyBillData.distinct('buildingId', {
            splitCode: { $in: splitCodes }
        });
        const totalCustomers = customerBuildings.length;
        
        // Pending invoices
        const pendingInvoices = await MonthlyBillData.countDocuments({
            splitCode: { $in: splitCodes },
            status: false
        });
        
        res.json({
            totalPickups,
            totalRevenue,
            totalCustomers,
            pendingInvoices
        });
    } catch (error) {
        console.error('[Franchisee] Stats error:', error);
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});

/**
 * Get pickups (filtered by company split codes)
 */
franchiseeRouter.get('/pickups', verifyFranchiseeToken, async (req, res) => {
    try {
        const { splitCodes } = req;
        const { page = 1, limit = 50, search = '' } = req.query;
        
        const query = { splitCode: { $in: splitCodes } };
        
        if (search) {
            query.$or = [
                { buildingId: { $regex: search, $options: 'i' } },
                { nameBin: { $regex: search, $options: 'i' } }
            ];
        }
        
        const pickups = await MonthlyBillData.find(query)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(parseInt(limit))
            .lean();
        
        const total = await MonthlyBillData.countDocuments(query);
        
        res.json({
            pickups,
            total,
            page: parseInt(page),
            limit: parseInt(limit),
            pages: Math.ceil(total / limit)
        });
    } catch (error) {
        console.error('[Franchisee] Pickups error:', error);
        res.status(500).json({ error: 'Failed to fetch pickups' });
    }
});

/**
 * Get customers (buildings in operational area)
 */
franchiseeRouter.get('/customers', verifyFranchiseeToken, async (req, res) => {
    try {
        const { splitCodes } = req;
        const { page = 1, limit = 50, search = '' } = req.query;
        
        // Get unique building IDs from pickups
        const buildingIds = await MonthlyBillData.distinct('buildingId', {
            splitCode: { $in: splitCodes }
        });
        
        const query = { buildingId: { $in: buildingIds } };
        
        if (search) {
            query.$or = [
                { fullName: { $regex: search, $options: 'i' } },
                { email: { $regex: search, $options: 'i' } },
                { buildingId: { $regex: search, $options: 'i' } }
            ];
        }
        
        const customers = await CustomerData.find(query)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(parseInt(limit))
            .lean();
        
        const total = await CustomerData.countDocuments(query);
        
        res.json({
            customers,
            total,
            page: parseInt(page),
            limit: parseInt(limit),
            pages: Math.ceil(total / limit)
        });
    } catch (error) {
        console.error('[Franchisee] Customers error:', error);
        res.status(500).json({ error: 'Failed to fetch customers' });
    }
});

/**
 * Get customer statement
 */
franchiseeRouter.get('/customers/:buildingId/statement', verifyFranchiseeToken, async (req, res) => {
    try {
        const { buildingId } = req.params;
        const { splitCodes } = req;
        
        // Verify building belongs to this company
        const pickupExists = await MonthlyBillData.findOne({
            buildingId,
            splitCode: { $in: splitCodes }
        });
        
        if (!pickupExists) {
            return res.status(403).json({ error: 'Access denied to this customer' });
        }
        
        const customer = await CustomerData.findOne({ buildingId });
        const pickups = await MonthlyBillData.find({
            buildingId,
            splitCode: { $in: splitCodes }
        }).sort({ createdAt: -1 });
        
        const totalAmount = pickups.reduce((sum, p) => sum + (p.amount || 0), 0);
        const paidPickups = pickups.filter(p => p.status === true);
        const unpaidPickups = pickups.filter(p => p.status === false);
        const totalPaid = paidPickups.reduce((sum, p) => sum + (p.amount || 0), 0);
        const totalUnpaid = unpaidPickups.reduce((sum, p) => sum + (p.amount || 0), 0);
        
        res.json({
            customer,
            pickups,
            summary: {
                totalPickups: pickups.length,
                totalAmount,
                totalPaid,
                totalUnpaid,
                paidCount: paidPickups.length,
                unpaidCount: unpaidPickups.length
            }
        });
    } catch (error) {
        console.error('[Franchisee] Statement error:', error);
        res.status(500).json({ error: 'Failed to generate statement' });
    }
});

/**
 * Get invoices
 */
franchiseeRouter.get('/invoices', verifyFranchiseeToken, async (req, res) => {
    try {
        const { splitCodes } = req;
        const { page = 1, limit = 50, status = 'all' } = req.query;
        
        const query = { splitCode: { $in: splitCodes } };
        
        if (status === 'paid') {
            query.status = true;
        } else if (status === 'unpaid') {
            query.status = false;
        }
        
        const invoices = await MonthlyBillData.find(query)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(parseInt(limit))
            .lean();
        
        const total = await MonthlyBillData.countDocuments(query);
        
        res.json({
            invoices,
            total,
            page: parseInt(page),
            limit: parseInt(limit),
            pages: Math.ceil(total / limit)
        });
    } catch (error) {
        console.error('[Franchisee] Invoices error:', error);
        res.status(500).json({ error: 'Failed to fetch invoices' });
    }
});

export default franchiseeRouter;
