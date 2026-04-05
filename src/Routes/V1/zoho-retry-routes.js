import express from 'express';
import FailedZohoInvoice from '../../Models/FailedZohoInvoice.js';
import ZohoToken from '../../Models/zohoToken.js';
import { createInvoiceZohoBooks } from '../../utils/zohoBooks.js';
import MonthlyBillData from '../../Models/monthlyBillData.js';

const router = express.Router();

/**
 * GET /zoho/retry/stats
 * Get statistics about failed invoices
 */
router.get('/stats', async (req, res) => {
    try {
        const total = await FailedZohoInvoice.countDocuments();
        
        // Group by error type
        const errorTypes = await FailedZohoInvoice.aggregate([
            {
                $group: {
                    _id: '$errorDetails.response.code',
                    count: { $sum: 1 },
                    message: { $first: '$errorDetails.response.message' }
                }
            },
            { $sort: { count: -1 } }
        ]);

        // Group by date
        const byDate = await FailedZohoInvoice.aggregate([
            {
                $group: {
                    _id: {
                        $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
                    },
                    count: { $sum: 1 }
                }
            },
            { $sort: { _id: 1 } }
        ]);

        // Get oldest and newest
        const oldest = await FailedZohoInvoice.findOne().sort({ createdAt: 1 });
        const newest = await FailedZohoInvoice.findOne().sort({ createdAt: -1 });

        res.json({
            success: true,
            stats: {
                total,
                errorTypes,
                byDate,
                oldest: oldest ? {
                    buildingId: oldest.buildingId,
                    createdAt: oldest.createdAt,
                    error: oldest.errorDetails?.response?.message || 'Unknown'
                } : null,
                newest: newest ? {
                    buildingId: newest.buildingId,
                    createdAt: newest.createdAt,
                    error: newest.errorDetails?.response?.message || 'Unknown'
                } : null
            }
        });
    } catch (error) {
        console.error('Error getting retry stats:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * GET /zoho/retry/list
 * List failed invoices with pagination
 */
router.get('/list', async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20;
        const skip = (page - 1) * limit;

        const total = await FailedZohoInvoice.countDocuments();
        const invoices = await FailedZohoInvoice.find()
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean();

        res.json({
            success: true,
            data: {
                invoices: invoices.map(inv => ({
                    id: inv._id,
                    buildingId: inv.buildingId,
                    createdAt: inv.createdAt,
                    retryCount: inv.retryCount,
                    error: inv.errorDetails?.response?.message || inv.errorDetails?.stack?.split('\n')[0] || 'Unknown'
                })),
                pagination: {
                    page,
                    limit,
                    total,
                    totalPages: Math.ceil(total / limit)
                }
            }
        });
    } catch (error) {
        console.error('Error listing failed invoices:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * POST /zoho/retry/single
 * Retry a single failed invoice
 */
router.post('/single', async (req, res) => {
    try {
        const { invoiceId } = req.body;

        if (!invoiceId) {
            return res.status(400).json({
                success: false,
                error: 'Invoice ID is required'
            });
        }

        const failedInvoice = await FailedZohoInvoice.findById(invoiceId);

        if (!failedInvoice) {
            return res.status(404).json({
                success: false,
                error: 'Failed invoice not found'
            });
        }

        // Get the monthly bill data
        const monthlyBillData = await MonthlyBillData.findOne({
            building_id: failedInvoice.buildingId
        }).sort({ createdAt: -1 });

        if (!monthlyBillData) {
            return res.status(404).json({
                success: false,
                error: 'Monthly bill data not found for this building'
            });
        }

        // Prepare invoice data
        const invoiceData = {
            building_id: monthlyBillData.building_id,
            customer_name: monthlyBillData.customer_name,
            customer_email: monthlyBillData.customer_email,
            customer_phone: monthlyBillData.customer_phone,
            customer_address: monthlyBillData.customer_address,
            customer_type: monthlyBillData.customer_type,
            pickups: monthlyBillData.pickups || [],
            total_amount: monthlyBillData.total_amount,
            outstanding_balance: monthlyBillData.outstanding_balance || 0,
            month: monthlyBillData.month,
            year: monthlyBillData.year,
        };

        // Retry the invoice creation
        const result = await createInvoiceZohoBooks(invoiceData);

        if (result && result.invoice_id) {
            // Remove from failed queue
            await FailedZohoInvoice.deleteOne({ _id: failedInvoice._id });

            res.json({
                success: true,
                message: 'Invoice created successfully',
                invoiceId: result.invoice_id
            });
        } else {
            res.status(500).json({
                success: false,
                error: 'Invoice creation failed - no invoice ID returned'
            });
        }

    } catch (error) {
        console.error('Error retrying single invoice:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * POST /zoho/retry/batch
 * Retry a batch of failed invoices
 */
router.post('/batch', async (req, res) => {
    try {
        const { limit = 10 } = req.body;

        const failedInvoices = await FailedZohoInvoice.find()
            .sort({ createdAt: 1 }) // Oldest first
            .limit(parseInt(limit));

        if (failedInvoices.length === 0) {
            return res.json({
                success: true,
                message: 'No failed invoices to retry',
                results: []
            });
        }

        const results = [];

        for (const failedInvoice of failedInvoices) {
            try {
                // Get the monthly bill data
                const monthlyBillData = await MonthlyBillData.findOne({
                    building_id: failedInvoice.buildingId
                }).sort({ createdAt: -1 });

                if (!monthlyBillData) {
                    results.push({
                        buildingId: failedInvoice.buildingId,
                        success: false,
                        error: 'No monthly bill data found'
                    });
                    continue;
                }

                // Prepare invoice data
                const invoiceData = {
                    building_id: monthlyBillData.building_id,
                    customer_name: monthlyBillData.customer_name,
                    customer_email: monthlyBillData.customer_email,
                    customer_phone: monthlyBillData.customer_phone,
                    customer_address: monthlyBillData.customer_address,
                    customer_type: monthlyBillData.customer_type,
                    pickups: monthlyBillData.pickups || [],
                    total_amount: monthlyBillData.total_amount,
                    outstanding_balance: monthlyBillData.outstanding_balance || 0,
                    month: monthlyBillData.month,
                    year: monthlyBillData.year,
                };

                // Retry the invoice creation
                const result = await createInvoiceZohoBooks(invoiceData);

                if (result && result.invoice_id) {
                    // Remove from failed queue
                    await FailedZohoInvoice.deleteOne({ _id: failedInvoice._id });

                    results.push({
                        buildingId: failedInvoice.buildingId,
                        success: true,
                        invoiceId: result.invoice_id
                    });
                } else {
                    results.push({
                        buildingId: failedInvoice.buildingId,
                        success: false,
                        error: 'No invoice ID returned'
                    });
                }

                // Rate limiting: wait 700ms between requests
                await new Promise(resolve => setTimeout(resolve, 700));

            } catch (error) {
                results.push({
                    buildingId: failedInvoice.buildingId,
                    success: false,
                    error: error.message
                });
            }
        }

        const successCount = results.filter(r => r.success).length;
        const failureCount = results.filter(r => !r.success).length;

        res.json({
            success: true,
            message: `Processed ${results.length} invoices: ${successCount} succeeded, ${failureCount} failed`,
            results,
            summary: {
                total: results.length,
                succeeded: successCount,
                failed: failureCount
            }
        });

    } catch (error) {
        console.error('Error retrying batch:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * GET /zoho/token/status
 * Get current token status
 */
router.get('/token/status', async (req, res) => {
    try {
        const tokenRecord = await ZohoToken.findOne().sort({ createdAt: -1 });

        if (!tokenRecord) {
            return res.status(404).json({
                success: false,
                error: 'No token found'
            });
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

        res.json({
            success: true,
            token: {
                id: tokenRecord._id,
                createdAt: tokenRecord.createdAt,
                expiresAt,
                minutesUntilExpiry,
                isExpired,
                isHealthy: minutesUntilExpiry > 10 && !isExpired
            }
        });

    } catch (error) {
        console.error('Error getting token status:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * DELETE /zoho/retry/clear
 * Clear all failed invoices (DANGEROUS - use with caution)
 */
router.delete('/clear', async (req, res) => {
    try {
        const { confirm } = req.body;

        if (confirm !== 'DELETE_ALL_FAILED_INVOICES') {
            return res.status(400).json({
                success: false,
                error: 'Confirmation string required'
            });
        }

        const result = await FailedZohoInvoice.deleteMany({});

        res.json({
            success: true,
            message: `Cleared ${result.deletedCount} failed invoices`,
            deletedCount: result.deletedCount
        });

    } catch (error) {
        console.error('Error clearing failed invoices:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

export default router;
