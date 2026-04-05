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
 * Check if a Zoho invoice already exists for this building
 * @param {string} buildingId - Building ID to check
 * @returns {Promise<Object|null>} Existing invoice or null
 */
async function checkExistingInvoice(buildingId) {
    try {
        // Check if there's already a successful invoice for this building
        const existingFailure = await FailedZohoInvoice.findOne({
            buildingId: buildingId,
            status: 'success',
            zohoInvoiceId: { $exists: true, $ne: null }
        }).sort({ resolvedAt: -1 });
        
        if (existingFailure && existingFailure.zohoInvoiceId) {
            console.log(`[ZohoRetry] ⚠️ Invoice already exists for ${buildingId}: ${existingFailure.zohoInvoiceId}`);
            return existingFailure;
        }
        
        return null;
    } catch (error) {
        console.error(`[ZohoRetry] Error checking existing invoice:`, error.message);
        return null;
    }
}

/**
 * Find or create failure record (prevents duplicates)
 * @param {string} buildingId - Building ID
 * @param {Object} data - Failure data
 * @returns {Promise<Object>} Failure record
 */
async function findOrCreateFailureRecord(buildingId, data) {
    try {
        // Try to find existing pending/failed record for this building
        let failureRecord = await FailedZohoInvoice.findOne({
            buildingId: buildingId,
            status: { $in: ['pending', 'failed', 'retrying'] }
        }).sort({ createdAt: 1 }); // Get the oldest one
        
        if (failureRecord) {
            // Update existing record
            console.log(`[ZohoRetry] 📝 Updating existing failure record for ${buildingId}`);
            failureRecord.retryCount = (failureRecord.retryCount || 0) + 3; // Add 3 for the inline retries
            failureRecord.lastRetryAt = new Date();
            failureRecord.errorMessage = data.errorMessage;
            failureRecord.errorDetails = data.errorDetails;
            failureRecord.status = 'failed';
            await failureRecord.save();
            return failureRecord;
        } else {
            // Create new record
            console.log(`[ZohoRetry] 📝 Creating new failure record for ${buildingId}`);
            failureRecord = await FailedZohoInvoice.create(data);
            return failureRecord;
        }
    } catch (error) {
        console.error(`[ZohoRetry] ⚠️ Error managing failure record:`, error.message);
        // Fallback: create new record
        return await FailedZohoInvoice.create(data);
    }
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
    
    const buildingId = formData.building_id || 'unknown';
    
    // STEP 1: Check if invoice already exists (deduplication)
    const existingInvoice = await checkExistingInvoice(buildingId);
    if (existingInvoice) {
        console.log(`[ZohoRetry] ✅ Returning existing invoice: ${existingInvoice.zohoInvoiceId}`);
        return {
            invoice: {
                invoice_id: existingInvoice.zohoInvoiceId
            },
            _isExisting: true
        };
    }
    
    try {
        // STEP 2: Attempt to create invoice with retry logic
        const zohoInvoice = await retryWithBackoff(
            () => createInvoiceZohoBooks(userInfo, formData),
            3, // Max 3 retries
            1000 // Start with 1 second delay
        );
        
        console.log('[ZohoRetry] ✅ Invoice created successfully:', zohoInvoice?.invoice?.invoice_id);
        
        // STEP 3: Mark any existing failure records as success
        try {
            await FailedZohoInvoice.updateMany(
                {
                    buildingId: buildingId,
                    status: { $in: ['pending', 'failed', 'retrying'] }
                },
                {
                    $set: {
                        status: 'success',
                        zohoInvoiceId: zohoInvoice?.invoice?.invoice_id,
                        resolvedAt: new Date()
                    }
                }
            );
            console.log(`[ZohoRetry] 📝 Marked existing failures as success for ${buildingId}`);
        } catch (updateError) {
            console.error(`[ZohoRetry] ⚠️ Failed to update existing records:`, updateError.message);
        }
        
        return zohoInvoice;
        
    } catch (error) {
        // STEP 4: All retries failed, log to failed queue (or update existing)
        console.error('[ZohoRetry] ❌ All retries exhausted. Logging to failed queue...');
        
        try {
            await findOrCreateFailureRecord(buildingId, {
                buildingId: buildingId,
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
        skipped: 0,
        errors: []
    };
    
    for (const failure of failures) {
        try {
            console.log(`[ZohoRetry] Retrying invoice for building ${failure.buildingId}...`);
            
            // Check if invoice already exists (deduplication)
            const existingInvoice = await checkExistingInvoice(failure.buildingId);
            if (existingInvoice) {
                console.log(`[ZohoRetry] ⏭️ Skipping ${failure.buildingId} - invoice already exists`);
                failure.status = 'success';
                failure.zohoInvoiceId = existingInvoice.zohoInvoiceId;
                failure.resolvedAt = new Date();
                await failure.save();
                results.skipped++;
                continue;
            }
            
            // Update status to retrying
            failure.status = 'retrying';
            failure.retryCount = (failure.retryCount || 0) + 1;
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
            failure.retryCount = (failure.retryCount || 0) + 1;
            await failure.save();
            
            results.failed++;
            results.errors.push({
                buildingId: failure.buildingId,
                error: error.message
            });
            
            console.error(`[ZohoRetry] ❌ Still failing: ${failure.buildingId} - ${error.message}`);
        }
    }
    
    console.log(`[ZohoRetry] Retry complete: ${results.success} success, ${results.failed} failed, ${results.skipped} skipped`);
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
    const retrying = stats.find(s => s._id === 'retrying')?.count || 0;
    
    return {
        total,
        pending,
        failed,
        success,
        retrying,
        needsRetry: pending + failed
    };
}

/**
 * Clean up duplicate failure records (keep oldest, mark rest as duplicate)
 * @returns {Promise<Object>} Cleanup results
 */
export async function cleanupDuplicateFailures() {
    console.log('[ZohoRetry] Starting cleanup of duplicate failure records...');
    
    const results = {
        total: 0,
        cleaned: 0,
        errors: []
    };
    
    try {
        // Find all building IDs with multiple failure records
        const duplicates = await FailedZohoInvoice.aggregate([
            {
                $match: {
                    status: { $in: ['pending', 'failed'] }
                }
            },
            {
                $group: {
                    _id: '$buildingId',
                    count: { $sum: 1 },
                    records: { $push: { id: '$_id', createdAt: '$createdAt', retryCount: '$retryCount' } }
                }
            },
            {
                $match: {
                    count: { $gt: 1 }
                }
            }
        ]);
        
        console.log(`[ZohoRetry] Found ${duplicates.length} buildings with duplicate failure records`);
        results.total = duplicates.length;
        
        for (const dup of duplicates) {
            try {
                // Sort by createdAt to keep the oldest
                const sorted = dup.records.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
                const keepId = sorted[0].id;
                const removeIds = sorted.slice(1).map(r => r.id);
                
                // Calculate total retry count
                const totalRetries = sorted.reduce((sum, r) => sum + (r.retryCount || 0), 0);
                
                // Update the oldest record with total retry count
                await FailedZohoInvoice.findByIdAndUpdate(keepId, {
                    $set: {
                        retryCount: totalRetries,
                        lastRetryAt: new Date()
                    }
                });
                
                // Mark duplicates as 'duplicate' status
                await FailedZohoInvoice.updateMany(
                    { _id: { $in: removeIds } },
                    {
                        $set: {
                            status: 'duplicate',
                            originalFailureId: keepId
                        }
                    }
                );
                
                results.cleaned++;
                console.log(`[ZohoRetry] ✅ Cleaned ${removeIds.length} duplicates for ${dup._id}`);
                
            } catch (error) {
                results.errors.push({
                    buildingId: dup._id,
                    error: error.message
                });
                console.error(`[ZohoRetry] ❌ Error cleaning ${dup._id}:`, error.message);
            }
        }
        
        console.log(`[ZohoRetry] Cleanup complete: ${results.cleaned}/${results.total} buildings cleaned`);
        return results;
        
    } catch (error) {
        console.error('[ZohoRetry] ❌ Cleanup failed:', error.message);
        throw error;
    }
}
