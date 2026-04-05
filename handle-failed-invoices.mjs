#!/usr/bin/env node
/**
 * Safely handle 2,045 failed Zoho invoices
 * 
 * Strategy:
 * 1. Clean up duplicate failure records (consolidate)
 * 2. Mark old failures (before token fix) for manual review
 * 3. Optionally retry recent failures (after token fix)
 */

import mongoose from 'mongoose';
import FailedZohoInvoice from './src/Models/FailedZohoInvoice.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/arcgis';
const TOKEN_FIX_DATE = new Date('2025-12-05T09:46:00Z'); // When token was fixed

async function connectDB() {
    try {
        await mongoose.connect(MONGODB_URI);
        console.log('✅ Connected to MongoDB');
    } catch (error) {
        console.error('❌ MongoDB connection failed:', error.message);
        process.exit(1);
    }
}

async function getStats() {
    const total = await FailedZohoInvoice.countDocuments();
    const byStatus = await FailedZohoInvoice.aggregate([
        {
            $group: {
                _id: '$status',
                count: { $sum: 1 }
            }
        }
    ]);
    
    const beforeFix = await FailedZohoInvoice.countDocuments({
        createdAt: { $lt: TOKEN_FIX_DATE }
    });
    
    const afterFix = await FailedZohoInvoice.countDocuments({
        createdAt: { $gte: TOKEN_FIX_DATE }
    });
    
    return {
        total,
        byStatus,
        beforeFix,
        afterFix
    };
}

async function cleanupDuplicates() {
    console.log('\n📋 STEP 1: Cleaning up duplicate failure records...');
    console.log('='.repeat(60));
    
    // Find buildings with multiple failure records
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
                records: { 
                    $push: { 
                        id: '$_id', 
                        createdAt: '$createdAt', 
                        retryCount: '$retryCount',
                        status: '$status'
                    } 
                }
            }
        },
        {
            $match: {
                count: { $gt: 1 }
            }
        }
    ]);
    
    console.log(`Found ${duplicates.length} buildings with duplicate records`);
    
    let cleaned = 0;
    let totalDuplicates = 0;
    
    for (const dup of duplicates) {
        // Sort by createdAt to keep the oldest
        const sorted = dup.records.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        const keepId = sorted[0].id;
        const removeIds = sorted.slice(1).map(r => r.id);
        
        totalDuplicates += removeIds.length;
        
        // Calculate total retry count
        const totalRetries = sorted.reduce((sum, r) => sum + (r.retryCount || 0), 0);
        
        // Update the oldest record
        await FailedZohoInvoice.findByIdAndUpdate(keepId, {
            $set: {
                retryCount: totalRetries,
                lastRetryAt: new Date(),
                notes: `Consolidated from ${dup.count} duplicate records`
            }
        });
        
        // Mark duplicates
        await FailedZohoInvoice.updateMany(
            { _id: { $in: removeIds } },
            {
                $set: {
                    status: 'duplicate',
                    originalFailureId: keepId,
                    notes: 'Duplicate record - consolidated into original'
                }
            }
        });
        
        cleaned++;
    }
    
    console.log(`✅ Cleaned ${totalDuplicates} duplicate records from ${cleaned} buildings`);
    return { cleaned, totalDuplicates };
}

async function categorizeFailures() {
      console.log('\n📋 STEP 2: Categorizing failures...');
    console.log('='.repeat(60));
    
    // Mark old failures (before token fix) for manual review
    const oldFailures = await FailedZohoInvoice.updateMany(
        {
            createdAt: { $lt: TOKEN_FIX_DATE },
            status: { $in: ['pending', 'failed'] }
        },
        {
            $set: {
                status: 'pending_review',
                notes: 'Failed during token expiration period (Nov 24 - Dec 5). Needs manual review.'
            }
        }
    );
    
    console.log(`✅ Marked ${oldFailures.modifiedCount} old failures for manual review`);
    
    // Count recent failures (after token fix)
    const recentFailures = await FailedZohoInvoice.countDocuments({
        createdAt: { $gte: TOKEN_FIX_DATE },
        status: { $in: ['pending', 'failed'] }
    });
    
    console.log(`📊 Found ${recentFailures} recent failures (after token fix)`);
    
    return {
        oldFailures: oldFailures.modifiedCount,
        recentFailures
    };
}

async function generateReport() {
    console.log('\n📊 FINAL STATISTICS');
    console.log('='.repeat(60));
    
    const stats = await getStats();
    
    console.log(`\nTotal Failure Records: ${stats.total}`);
    console.log(`\nBy Status:`);
    for (const s of stats.byStatus) {
        console.log(`  ${s._id}: ${s.count}`);
    }
    
    console.log(`\nBy Time Period:`);
    console.log(`  Before Token Fix (Nov 24 - Dec 5): ${stats.beforeFix}`);
    console.log(`  After Token Fix (Dec 5+): ${stats.afterFix}`);
    
    // Get unique buildings
    const uniqueBuildings = await FailedZohoInvoice.distinct('buildingId', {
        status: { $in: ['pending', 'failed', 'pending_review'] }
    });
    
    console.log(`\nUnique Buildings with Failures: ${uniqueBuildings.length}`);
    
    return stats;
}

async function main() {
    console.log('🔧 FAILED INVOICE HANDLER');
    console.log('='.repeat(60));
    console.log(`Token Fix Date: ${TOKEN_FIX_DATE.toISOString()}`);
    console.log('');
    
    await connectDB();
    
    // Get initial stats
    console.log('📊 INITIAL STATISTICS');
    console.log('='.repeat(60));
    const initialStats = await getStats();
    console.log(`Total Failure Records: ${initialStats.total}`);
    console.log(`Before Token Fix: ${initialStats.beforeFix}`);
    console.log(`After Token Fix: ${initialStats.afterFix}`);
    
    // Step 1: Clean up duplicates
    const cleanupResult = await cleanupDuplicates();
    
    // Step 2: Categorize failures
    const categorizeResult = await categorizeFailures();
    
    // Step 3: Generate final report
    await generateReport();
    
    console.log('\n✅ PROCESSING COMPLETE');
    console.log('='.repeat(60));
    console.log(`Duplicate records consolidated: ${cleanupResult.totalDuplicates}`);
    console.log(`Old failures marked for review: ${categorizeResult.oldFailures}`);
    console.log(`Recent failures (may retry): ${categorizeResult.recentFailures}`);
    console.log('');
    console.log('Next Steps:');
    console.log('  1. Review "pending_review" failures manually');
    console.log('  2. Decide whether to retry or archive them');
    console.log('  3. Monitor "failed" status for new failures');
    
    await mongoose.disconnect();
    console.log('\n✅ Disconnected from MongoDB');
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
    main().catch(error => {
        console.error('❌ Error:', error);
        process.exit(1);
    });
}

export { cleanupDuplicates, categorizeFailures, generateReport };
