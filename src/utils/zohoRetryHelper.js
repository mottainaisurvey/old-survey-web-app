import { createInvoiceZohoBooks } from './zohoBooks.js';
import FailedZohoInvoice from '../Models/FailedZohoInvoice.js';

/**
 * Retry Zoho invoice creation with exponential backoff
 * @param {Function} fn - Function to retry
 * @param {number} maxRetries - Maximum retry attempts
 * @param {number} delay - Initial delay in ms
 * @returns {Promise<any>} Result of successful attempt
 */
async function retryWithBackoff(fn, maxRetries = 3, delay = 1000) {
    let lastError;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            console.log(`[ZohoRetry] Attempt ${attempt}/${maxRetries}`);
            const result = await fn();
            if (attempt > 1) {
                console.log(`[ZohoRetry] ✅ Success on attempt ${attempt}`);
            }
            return result;
        } catch (error) {
            lastError = error;
            console.error(`[ZohoRetry] ❌ Attempt ${attempt} failed:`, error.message);
            
            if (attempt < maxRetries) {
                const waitTime = delay * Math.pow(2, attempt - 1); // Exponential backoff
                console.log(`[ZohoRetry] Waiting ${waitTime}ms before retry...`);
                await new Promise(resolve => setTimeout(resolve, waitTime));
            }
        }
    }
    
    throw lastError;
}

/**
 * Create Zoho invoice with retry logic and failure tracking
 * @param {Object} userInfo - User information
 * @param {Object} formData - Form data
 * @param {Object} options - Additional options
 * @returns {Promise<Object>} Zoho invoice or null
 */
export async function createZohoInvoiceWithRetry(userInfo, formData, options = {}) {
    const { 
        splitCode = '', 
        paystackInvoiceId = null, 
        monthlyBillDataId = null 
    } = options;
    
    try {
        // Attempt to create invoice with retry logic
        const zohoInvoice = await retryWithBackoff(
            () => createInvoiceZohoBooks(userInfo, formData),
            3, // Max 3 retries
            1000 // Start with 1 second delay
        );
        
        console.log('[ZohoRetry] ✅ Invoice created successfully:', zohoInvoice?.invoice?.invoice_id);
        return zohoInvoice;
        
    } catch (error) {
        // All retries failed, log to failed queue
        console.error('[ZohoRetry] ❌ All retries exhausted. Logging to failed queue...');
        
        try {
            await FailedZohoInvoice.create({
                buildingId: formData.building_id || 'unknown',
                userInfo: {
                    fullName: userInfo.fullName,
                    email: userInfo.email,
                    phone_number: userInfo.phone_number
                },
                formData: formData,
                splitCode: splitCode,
                paystackInvoiceId: paystackInvoiceId,
                monthlyBillDataId: monthlyBillDataId,
                errorMessage: error.message || 'Unknown error',
                errorDetails: {
                    code: error.code,
                    response: error.response?.data,
                    stack: error.stack
                },
                retryCount: 3,
                lastRetryAt: new Date(),
                status: 'failed'
            });
            
            console.log('[ZohoRetry] 📝 Failed invoice logged to database for manual retry');
        } catch (dbError) {
            console.error('[ZohoRetry] ⚠️ Failed to log to database:', dbError.message);
        }
        
        // Return null instead of throwing to prevent blocking the main flow
        return null;
    }
}

/**
 * Manually retry failed Zoho invoices from the queue
 * @param {number} limit - Maximum number of failures to retry
 * @returns {Promise<Object>} Retry results
 */
export async function retryFailedZohoInvoices(limit = 10) {
    console.log(`[ZohoRetry] Starting manual retry of failed invoices (limit: ${limit})...`);
    
    const failures = await FailedZohoInvoice.find({ 
        status: { $in: ['pending', 'failed'] } 
    })
    .sort({ createdAt: 1 })
    .limit(limit);
    
    console.log(`[ZohoRetry] Found ${failures.length} failed invoices to retry`);
    
    const results = {
        total: failures.length,
        success: 0,
        failed: 0,
        errors: []
    };
    
    for (const failure of failures) {
        try {
            console.log(`[ZohoRetry] Retrying invoice for building ${failure.buildingId}...`);
            
            // Update status to retrying
            failure.status = 'retrying';
            failure.retryCount += 1;
            failure.lastRetryAt = new Date();
            await failure.save();
            
            // Attempt to create invoice
            const zohoInvoice = await createInvoiceZohoBooks(
                failure.userInfo,
                failure.formData
            );
            
            // Success! Update record
            failure.status = 'success';
            failure.zohoInvoiceId = zohoInvoice?.invoice?.invoice_id;
            failure.resolvedAt = new Date();
            await failure.save();
            
            results.success++;
            console.log(`[ZohoRetry] ✅ Success: ${failure.buildingId} → ${failure.zohoInvoiceId}`);
            
        } catch (error) {
            // Still failing
            failure.status = 'failed';
            failure.errorMessage = error.message;
            await failure.save();
            
            results.failed++;
            results.errors.push({
                buildingId: failure.buildingId,
                error: error.message
            });
            
            console.error(`[ZohoRetry] ❌ Still failing: ${failure.buildingId} - ${error.message}`);
        }
    }
    
    console.log(`[ZohoRetry] Retry complete: ${results.success} success, ${results.failed} failed`);
    return results;
}

/**
 * Get statistics on failed Zoho invoices
 * @returns {Promise<Object>} Statistics
 */
export async function getFailedInvoiceStats() {
    const stats = await FailedZohoInvoice.aggregate([
        {
            $group: {
                _id: '$status',
                count: { $sum: 1 }
            }
        }
    ]);
    
    const total = await FailedZohoInvoice.countDocuments();
    const pending = stats.find(s => s._id === 'pending')?.count || 0;
    const failed = stats.find(s => s._id === 'failed')?.count || 0;
    const success = stats.find(s => s._id === 'success')?.count || 0;
    
    return {
        total,
        pending,
        failed,
        success,
        needsRetry: pending + failed
    };
}
