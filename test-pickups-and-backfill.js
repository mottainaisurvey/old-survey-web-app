/**
 * Test Pickups and Price Backfill Script
 * 
 * Purpose:
 * 1. Create test pickups for all scenarios (residential/commercial, PAYT/monthly)
 * 2. Backfill prices for existing pickups that have missing or incorrect amounts
 * 
 * Usage:
 * node test-pickups-and-backfill.js
 */

const mongoose = require('mongoose');

// MongoDB connection
const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';

// Pricing structure (matches Survey123 form)
const PRICING = {
  residential: {
    low: 1000,
    medium: 2000,
    high: 3000,
  },
  commercial: {
    '240 LITRE WHEELIE BIN': 6000,
    'MAMMOTH (1100 LITRE)': 35000,
    '6 CBM SKIP BIN': 100000,
    '10 CBM SKIP BIN': 150000,
    '27 CBM DINO BIN': 270000,
    '7-11 TONNE COMPACTOR': 380000,
  },
};

// FormSubmission Schema
const FormSubmissionSchema = new mongoose.Schema({
  formId: String,
  supervisorId: String,
  firstPhoto: String,
  customerType: String,
  socioClass: String,
  binType: String,
  wheelieBinType: String,
  binQuantity: Number,
  buildingId: String,
  pickUpDate: String,
  pickupDate: Date,
  secondPhoto: String,
  incidentReport: String,
  userId: String,
  amount: Number,
  firstPhotoUrl: String,
  secondPhotoUrl: String,
  companyId: String,
  companyName: String,
  createdAt: Date,
}, { collection: 'formsubmissions' });

const FormSubmission = mongoose.model('FormSubmission', FormSubmissionSchema);

/**
 * Calculate price based on customer type, socio class, bin type, and quantity
 */
function calculatePrice(customerType, socioClass, binType, binQuantity) {
  let unitPrice = 0;

  if (customerType === 'residential') {
    // Residential pricing by socio-economic class
    const socioClassLower = (socioClass || 'medium').toLowerCase();
    unitPrice = PRICING.residential[socioClassLower] || PRICING.residential.medium;
  } else if (customerType === 'commercial') {
    // Commercial pricing by bin type
    unitPrice = PRICING.commercial[binType] || 0;
    
    // If bin type not found, try to match partial
    if (unitPrice === 0) {
      for (const [key, value] of Object.entries(PRICING.commercial)) {
        if (binType.toUpperCase().includes(key.toUpperCase()) || 
            key.toUpperCase().includes(binType.toUpperCase())) {
          unitPrice = value;
          break;
        }
      }
    }
  }

  return unitPrice * (binQuantity || 1);
}

/**
 * Create test pickups for all scenarios
 */
async function createTestPickups() {
  console.log('\n📝 Creating Test Pickups...\n');

  const testPickups = [
    // Residential - Low Socio Class - PAYT
    {
      customerType: 'residential',
      socioClass: 'low',
      binType: 'SMALL (120 LITRE)',
      binQuantity: 1,
      buildingId: 'TEST-R-LOW-PAYT-001',
      pickUpDate: 'Nov 25, 2025',
      userId: 'test-user-001',
      formId: 'test-form-001',
      supervisorId: 'test-supervisor',
      incidentReport: 'Test pickup - Residential Low PAYT',
    },
    // Residential - Medium Socio Class - PAYT
    {
      customerType: 'residential',
      socioClass: 'medium',
      binType: 'MEDIUM (240 LITRE)',
      binQuantity: 2,
      buildingId: 'TEST-R-MED-PAYT-002',
      pickUpDate: 'Nov 25, 2025',
      userId: 'test-user-001',
      formId: 'test-form-001',
      supervisorId: 'test-supervisor',
      incidentReport: 'Test pickup - Residential Medium PAYT',
    },
    // Residential - High Socio Class - PAYT
    {
      customerType: 'residential',
      socioClass: 'high',
      binType: 'LARGE (660 LITRE)',
      binQuantity: 3,
      buildingId: 'TEST-R-HIGH-PAYT-003',
      pickUpDate: 'Nov 25, 2025',
      userId: 'test-user-001',
      formId: 'test-form-001',
      supervisorId: 'test-supervisor',
      incidentReport: 'Test pickup - Residential High PAYT',
    },
    // Commercial - Wheelie Bin - PAYT
    {
      customerType: 'commercial',
      binType: '240 LITRE WHEELIE BIN',
      wheelieBinType: '240L',
      binQuantity: 1,
      buildingId: 'TEST-C-WHEELIE-PAYT-004',
      pickUpDate: 'Nov 25, 2025',
      userId: 'test-user-001',
      formId: 'test-form-001',
      supervisorId: 'test-supervisor',
      companyId: 'TEST-COMP-001',
      companyName: 'Test Company Ltd',
      incidentReport: 'Test pickup - Commercial Wheelie Bin PAYT',
    },
    // Commercial - Mammoth - PAYT
    {
      customerType: 'commercial',
      binType: 'MAMMOTH (1100 LITRE)',
      binQuantity: 2,
      buildingId: 'TEST-C-MAMMOTH-PAYT-005',
      pickUpDate: 'Nov 25, 2025',
      userId: 'test-user-001',
      formId: 'test-form-001',
      supervisorId: 'test-supervisor',
      companyId: 'TEST-COMP-002',
      companyName: 'Big Business Corp',
      incidentReport: 'Test pickup - Commercial Mammoth PAYT',
    },
    // Commercial - 6 CBM - Monthly
    {
      customerType: 'commercial',
      binType: '6 CBM SKIP BIN',
      binQuantity: 1,
      buildingId: 'TEST-C-6CBM-MONTHLY-006',
      pickUpDate: 'Nov 25, 2025',
      userId: 'test-user-001',
      formId: 'test-form-001',
      supervisorId: 'test-supervisor',
      companyId: 'TEST-COMP-003',
      companyName: 'Monthly Subscriber Inc',
      incidentReport: 'Test pickup - Commercial 6 CBM Monthly',
    },
    // Commercial - 10 CBM - Monthly
    {
      customerType: 'commercial',
      binType: '10 CBM SKIP BIN',
      binQuantity: 1,
      buildingId: 'TEST-C-10CBM-MONTHLY-007',
      pickUpDate: 'Nov 25, 2025',
      userId: 'test-user-001',
      formId: 'test-form-001',
      supervisorId: 'test-supervisor',
      companyId: 'TEST-COMP-004',
      companyName: 'Enterprise Solutions Ltd',
      incidentReport: 'Test pickup - Commercial 10 CBM Monthly',
    },
    // Commercial - Dino Bin - Monthly
    {
      customerType: 'commercial',
      binType: '27 CBM DINO BIN',
      binQuantity: 1,
      buildingId: 'TEST-C-DINO-MONTHLY-008',
      pickUpDate: 'Nov 25, 2025',
      userId: 'test-user-001',
      formId: 'test-form-001',
      supervisorId: 'test-supervisor',
      companyId: 'TEST-COMP-005',
      companyName: 'Large Corporation PLC',
      incidentReport: 'Test pickup - Commercial Dino Bin Monthly',
    },
    // Commercial - Compactor - Monthly
    {
      customerType: 'commercial',
      binType: '7-11 TONNE COMPACTOR',
      binQuantity: 1,
      buildingId: 'TEST-C-COMPACTOR-MONTHLY-009',
      pickUpDate: 'Nov 25, 2025',
      userId: 'test-user-001',
      formId: 'test-form-001',
      supervisorId: 'test-supervisor',
      companyId: 'TEST-COMP-006',
      companyName: 'Industrial Complex Ltd',
      incidentReport: 'Test pickup - Commercial Compactor Monthly',
    },
  ];

  const results = [];

  for (const pickup of testPickups) {
    // Calculate amount
    const amount = calculatePrice(
      pickup.customerType,
      pickup.socioClass,
      pickup.binType,
      pickup.binQuantity
    );

    // Parse date
    const pickupDate = new Date(pickup.pickUpDate);

    const testPickup = new FormSubmission({
      ...pickup,
      amount,
      pickupDate,
      createdAt: new Date(),
    });

    try {
      await testPickup.save();
      results.push({
        buildingId: pickup.buildingId,
        customerType: pickup.customerType,
        socioClass: pickup.socioClass || 'N/A',
        binType: pickup.binType,
        binQuantity: pickup.binQuantity,
        amount,
        status: '✅ Created',
      });
      console.log(`✅ Created: ${pickup.buildingId} - ${pickup.customerType} - ₦${amount.toLocaleString()}`);
    } catch (error) {
      results.push({
        buildingId: pickup.buildingId,
        status: `❌ Error: ${error.message}`,
      });
      console.error(`❌ Error creating ${pickup.buildingId}:`, error.message);
    }
  }

  return results;
}

/**
 * Backfill prices for existing pickups
 */
async function backfillPrices() {
  console.log('\n🔄 Backfilling Prices for Existing Pickups...\n');

  // Find all pickups with missing or zero amounts
  const pickupsToFix = await FormSubmission.find({
    $or: [
      { amount: null },
      { amount: 0 },
      { amount: { $exists: false } },
    ],
  });

  console.log(`Found ${pickupsToFix.length} pickups with missing/zero amounts\n`);

  const results = {
    updated: 0,
    skipped: 0,
    errors: 0,
    details: [],
  };

  for (const pickup of pickupsToFix) {
    try {
      // Calculate the correct amount
      const calculatedAmount = calculatePrice(
        pickup.customerType,
        pickup.socioClass,
        pickup.binType,
        pickup.binQuantity
      );

      if (calculatedAmount === 0) {
        console.log(`⚠️  Skipped: ${pickup.buildingId} - Unable to calculate price (unknown bin type: ${pickup.binType})`);
        results.skipped++;
        results.details.push({
          buildingId: pickup.buildingId,
          customerType: pickup.customerType,
          binType: pickup.binType,
          status: '⚠️ Skipped (unknown bin type)',
        });
        continue;
      }

      // Update the pickup
      pickup.amount = calculatedAmount;
      await pickup.save();

      console.log(`✅ Updated: ${pickup.buildingId} - ${pickup.customerType} - ${pickup.binType} - ₦${calculatedAmount.toLocaleString()}`);
      results.updated++;
      results.details.push({
        buildingId: pickup.buildingId,
        customerType: pickup.customerType,
        socioClass: pickup.socioClass || 'N/A',
        binType: pickup.binType,
        binQuantity: pickup.binQuantity,
        oldAmount: pickup.amount || 0,
        newAmount: calculatedAmount,
        status: '✅ Updated',
      });
    } catch (error) {
      console.error(`❌ Error updating ${pickup.buildingId}:`, error.message);
      results.errors++;
      results.details.push({
        buildingId: pickup.buildingId,
        status: `❌ Error: ${error.message}`,
      });
    }
  }

  return results;
}

/**
 * Main execution
 */
async function main() {
  try {
    console.log('🚀 Starting Test Pickups and Price Backfill Script\n');
    console.log(`📊 Connecting to MongoDB: ${MONGODB_URI}\n`);

    await mongoose.connect(MONGODB_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });

    console.log('✅ Connected to MongoDB\n');

    // Get initial counts
    const totalPickups = await FormSubmission.countDocuments({});
    const pickupsWithoutAmount = await FormSubmission.countDocuments({
      $or: [
        { amount: null },
        { amount: 0 },
        { amount: { $exists: false } },
      ],
    });

    console.log('📊 Current Database Status:');
    console.log(`   Total pickups: ${totalPickups}`);
    console.log(`   Pickups without amount: ${pickupsWithoutAmount}`);
    console.log(`   Pickups with amount: ${totalPickups - pickupsWithoutAmount}\n`);

    // Create test pickups
    console.log('═══════════════════════════════════════════════════════════');
    console.log('STEP 1: CREATE TEST PICKUPS');
    console.log('═══════════════════════════════════════════════════════════');
    const testResults = await createTestPickups();

    // Backfill prices
    console.log('\n═══════════════════════════════════════════════════════════');
    console.log('STEP 2: BACKFILL PRICES FOR EXISTING PICKUPS');
    console.log('═══════════════════════════════════════════════════════════');
    const backfillResults = await backfillPrices();

    // Get final counts
    const finalTotalPickups = await FormSubmission.countDocuments({});
    const finalPickupsWithoutAmount = await FormSubmission.countDocuments({
      $or: [
        { amount: null },
        { amount: 0 },
        { amount: { $exists: false } },
      ],
    });

    // Summary
    console.log('\n═══════════════════════════════════════════════════════════');
    console.log('SUMMARY');
    console.log('═══════════════════════════════════════════════════════════\n');

    console.log('📝 Test Pickups Created:');
    console.log(`   Total: ${testResults.length}`);
    console.log(`   Successful: ${testResults.filter(r => r.status === '✅ Created').length}`);
    console.log(`   Failed: ${testResults.filter(r => r.status.startsWith('❌')).length}\n`);

    console.log('🔄 Price Backfill Results:');
    console.log(`   Updated: ${backfillResults.updated}`);
    console.log(`   Skipped: ${backfillResults.skipped}`);
    console.log(`   Errors: ${backfillResults.errors}\n`);

    console.log('📊 Final Database Status:');
    console.log(`   Total pickups: ${finalTotalPickups} (was ${totalPickups})`);
    console.log(`   Pickups without amount: ${finalPickupsWithoutAmount} (was ${pickupsWithoutAmount})`);
    console.log(`   Pickups with amount: ${finalTotalPickups - finalPickupsWithoutAmount} (was ${totalPickups - pickupsWithoutAmount})\n`);

    // Test Pickup Details Table
    console.log('═══════════════════════════════════════════════════════════');
    console.log('TEST PICKUP DETAILS');
    console.log('═══════════════════════════════════════════════════════════\n');
    console.table(testResults);

    // Save detailed report
    const report = {
      timestamp: new Date().toISOString(),
      testPickups: testResults,
      backfillResults: backfillResults.details,
      summary: {
        testPickupsCreated: testResults.length,
        pricesBackfilled: backfillResults.updated,
        pricesSkipped: backfillResults.skipped,
        errors: backfillResults.errors,
        initialPickupsWithoutAmount: pickupsWithoutAmount,
        finalPickupsWithoutAmount: finalPickupsWithoutAmount,
      },
    };

    const fs = require('fs');
    fs.writeFileSync(
      '/home/ubuntu/test-pickups-report.json',
      JSON.stringify(report, null, 2)
    );
    console.log('\n📄 Detailed report saved to: /home/ubuntu/test-pickups-report.json\n');

    console.log('✅ Script completed successfully!\n');
  } catch (error) {
    console.error('❌ Script failed:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
    console.log('🔌 Disconnected from MongoDB\n');
  }
}

// Run the script
main();
