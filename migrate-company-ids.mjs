#!/usr/bin/env node
/**
 * Data Migration Script: Populate companyId in Pickup Records
 * 
 * Purpose: Link existing pickup records to their respective MAFs (companies)
 * by populating the companyId field based on the userId (field worker).
 * 
 * Logic:
 * 1. Find all pickups without companyId
 * 2. Look up the user (field worker) who submitted each pickup
 * 3. Copy the user's companyId to the pickup record
 * 
 * Date: November 25, 2025
 */

import mongoose from 'mongoose';

const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';

// Define schemas
const userSchema = new mongoose.Schema({}, { strict: false });
const formSubmissionSchema = new mongoose.Schema({}, { strict: false });

async function migrateCompanyIds() {
  try {
    console.log('🔄 Starting Company ID Migration...\n');
    
    // Connect to MongoDB
    console.log('📡 Connecting to MongoDB...');
    await mongoose.connect(MONGODB_URI);
    console.log('✅ Connected to MongoDB\n');
    
    // Get models
    const User = mongoose.model('User', userSchema, 'users');
    const FormSubmission = mongoose.model('FormSubmission', formSubmissionSchema, 'formsubmissions');
    
    // Find pickups without companyId
    console.log('🔍 Finding pickups without companyId...');
    const pickupsWithoutCompanyId = await FormSubmission.find({
      $or: [
        { companyId: { $exists: false } },
        { companyId: null },
        { companyId: '' }
      ]
    });
    
    console.log(`📊 Found ${pickupsWithoutCompanyId.length} pickups without companyId\n`);
    
    if (pickupsWithoutCompanyId.length === 0) {
      console.log('✅ All pickups already have companyId. Nothing to migrate.');
      await mongoose.disconnect();
      return;
    }
    
    // Migrate each pickup
    let updated = 0;
    let skipped = 0;
    let errors = 0;
    
    console.log('🔄 Starting migration...\n');
    
    for (let i = 0; i < pickupsWithoutCompanyId.length; i++) {
      const pickup = pickupsWithoutCompanyId[i];
      
      try {
        // Find the user who submitted this pickup
        const user = await User.findById(pickup.userId);
        
        if (user && user.companyId) {
          // Update pickup with companyId
          await FormSubmission.updateOne(
            { _id: pickup._id },
            { 
              $set: { 
                companyId: user.companyId,
                companyName: user.companyName || null
              } 
            }
          );
          updated++;
          
          // Progress indicator
          if ((i + 1) % 100 === 0) {
            console.log(`   Processed ${i + 1}/${pickupsWithoutCompanyId.length} pickups...`);
          }
        } else {
          skipped++;
          if (!user) {
            console.log(`⚠️  Skipped pickup ${pickup._id}: User ${pickup.userId} not found`);
          } else {
            console.log(`⚠️  Skipped pickup ${pickup._id}: User ${user.fullName} has no companyId`);
          }
        }
      } catch (error) {
        errors++;
        console.error(`❌ Error processing pickup ${pickup._id}:`, error.message);
      }
    }
    
    console.log('\n📊 Migration Summary:');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`✅ Updated:  ${updated} pickups`);
    console.log(`⚠️  Skipped:  ${skipped} pickups`);
    console.log(`❌ Errors:   ${errors} pickups`);
    console.log(`📊 Total:    ${pickupsWithoutCompanyId.length} pickups`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    
    // Verify results
    console.log('🔍 Verifying migration...');
    const remainingWithoutCompanyId = await FormSubmission.find({
      $or: [
        { companyId: { $exists: false } },
        { companyId: null },
        { companyId: '' }
      ]
    }).countDocuments();
    
    console.log(`📊 Pickups still without companyId: ${remainingWithoutCompanyId}\n`);
    
    if (remainingWithoutCompanyId === 0) {
      console.log('✅ Migration completed successfully! All pickups now have companyId.');
    } else {
      console.log(`⚠️  Migration completed with ${remainingWithoutCompanyId} pickups still missing companyId.`);
      console.log('   These pickups may belong to users without companyId or deleted users.');
    }
    
    // Disconnect
    await mongoose.disconnect();
    console.log('\n✅ Disconnected from MongoDB');
    console.log('✅ Migration script completed!\n');
    
  } catch (error) {
    console.error('❌ Migration failed:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

// Run migration
migrateCompanyIds();
