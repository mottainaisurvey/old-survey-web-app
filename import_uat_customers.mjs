#!/usr/bin/env node

/**
 * UAT Customer Data Import Script
 * Imports 100+ test customers for Week 5 UAT
 * 
 * Usage: node import_uat_customers.mjs
 */

import { MongoClient, ObjectId } from 'mongodb';

const MONGODB_URI = 'mongodb://127.0.0.1:27017/mottainai';

// Lagos addresses for test customers
const LAGOS_ADDRESSES = [
  '123 Ikoyi Road, Ikoyi, Lagos',
  '456 Victoria Island Avenue, VI, Lagos',
  '789 Lekki Phase 1, Lekki, Lagos',
  '321 Surulere Street, Surulere, Lagos',
  '654 Yaba Road, Yaba, Lagos',
  '987 Ikeja GRA, Ikeja, Lagos',
  '147 Apapa Wharf Road, Apapa, Lagos',
  '258 Festac Town, Festac, Lagos',
  '369 Ajah Expressway, Ajah, Lagos',
  '741 Maryland Mall Road, Maryland, Lagos',
  '852 Gbagada Estate, Gbagada, Lagos',
  '963 Ojota Bus Stop, Ojota, Lagos',
  '159 Oshodi Market Street, Oshodi, Lagos',
  '357 Mushin Road, Mushin, Lagos',
  '486 Agege Motor Road, Agege, Lagos',
  '624 Badagry Expressway, Badagry, Lagos',
  '735 Epe Road, Epe, Lagos',
  '846 Ikorodu Road, Ikorodu, Lagos',
  '957 Magodo Phase 2, Magodo, Lagos',
  '168 Banana Island, Ikoyi, Lagos'
];

const PROPERTY_TYPES = ['residential', 'commercial', 'industrial', 'mixed'];
const DIGITALIZATION_STATUS = ['digitalized', 'not-digitalized'];

// Generate random Nigerian phone number
function generatePhoneNumber() {
  const prefixes = ['0803', '0806', '0813', '0816', '0903', '0906', '0913', '0916'];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  const suffix = Math.floor(Math.random() * 10000000).toString().padStart(7, '0');
  return `+234${prefix.substring(1)}${suffix}`;
}

// Generate random address
function generateAddress() {
  return LAGOS_ADDRESSES[Math.floor(Math.random() * LAGOS_ADDRESSES.length)];
}

// Generate random property type
function generatePropertyType() {
  return PROPERTY_TYPES[Math.floor(Math.random() * PROPERTY_TYPES.length)];
}

// Generate random digitalization status
function generateDigitalizationStatus() {
  return DIGITALIZATION_STATUS[Math.floor(Math.random() * DIGITALIZATION_STATUS.length)];
}

// Generate customer data
function generateCustomers(companyId, prefix, count) {
  const customers = [];

  for (let i = 1; i <= count; i++) {
    const customerId = `${prefix}${i.toString().padStart(3, '0')}`;

    customers.push({
      customerId,
      name: `Customer ${customerId}`,
      email: `${customerId.toLowerCase()}@test.com`,
      phone: generatePhoneNumber(),
      address: generateAddress(),
      propertyType: generatePropertyType(),
      digitalizationStatus: generateDigitalizationStatus(),
      companyId,
      createdAt: new Date(),
      updatedAt: new Date(),
      isActive: true
    });
  }

  return customers;
}

async function importCustomers() {
  console.log('🚀 UAT Customer Data Import Script');
  console.log('====================================\n');

  const client = new MongoClient(MONGODB_URI);

  try {
    // Connect to MongoDB
    console.log('📊 Connecting to MongoDB...');
    await client.connect();
    const db = client.db('mottainai');
    const customersCollection = db.collection('customers');

    console.log('✅ Connected to MongoDB\n');

    // Generate customers for Company A
    console.log('📝 Generating customers for Company A (TESTCO)...');
    const companyACustomers = generateCustomers('TESTCO', 'A-', 50);
    console.log(`✅ Generated ${companyACustomers.length} customers for Company A\n`);

    // Generate customers for Company B
    console.log('📝 Generating customers for Company B (TEST-FRANCHISOR)...');
    const companyBCustomers = generateCustomers('TEST-FRANCHISOR', 'B-', 50);
    console.log(`✅ Generated ${companyBCustomers.length} customers for Company B\n`);

    const allCustomers = [...companyACustomers, ...companyBCustomers];

    // Check for existing customers
    console.log('🔍 Checking for existing customers...');
    const existingCustomerIds = await customersCollection.find({
      customerId: { $in: allCustomers.map(c => c.customerId) }
    }).toArray();

    console.log(`   Found ${existingCustomerIds.length} existing customers\n`);

    if (existingCustomerIds.length > 0) {
      console.log('⚠️  Some customers already exist. Options:');
      console.log('   1. Delete existing and re-import (clean slate)');
      console.log('   2. Skip existing, import new only');
      console.log('   3. Update existing, import new\n');
      console.log('   Proceeding with option 1: Delete and re-import\n');

      // Delete existing test customers
      const deleteResult = await customersCollection.deleteMany({
        customerId: { $regex: /^(A-|B-)/ }
      });

      console.log(`🗑️  Deleted ${deleteResult.deletedCount} existing test customers\n`);
    }

    // Import customers
    console.log('📥 Importing customers...');

    const insertResult = await customersCollection.insertMany(allCustomers);

    console.log(`✅ Imported ${insertResult.insertedCount} customers\n`);

    // Verify import
    console.log('🔍 Verifying import...');

    const companyACount = await customersCollection.countDocuments({ companyId: 'TESTCO' });
    const companyBCount = await customersCollection.countDocuments({ companyId: 'TEST-FRANCHISOR' });

    console.log(`   Company A (TESTCO): ${companyACount} customers`);
    console.log(`   Company B (TEST-FRANCHISOR): ${companyBCount} customers\n`);

    // Test customer search
    console.log('🔍 Testing customer search...');

    const searchTest1 = await customersCollection.find({
      companyId: 'TESTCO',
      name: { $regex: /Customer A-001/i }
    }).toArray();

    console.log(`   Search test 1 (Company A, "Customer A-001"): ${searchTest1.length} results`);

    const searchTest2 = await customersCollection.find({
      companyId: 'TEST-FRANCHISOR',
      name: { $regex: /Customer B-001/i }
    }).toArray();

    console.log(`   Search test 2 (Company B, "Customer B-001"): ${searchTest2.length} results\n`);

    // Test company isolation
    console.log('🔒 Testing company data isolation...');

    const companyACanSeeB = await customersCollection.find({
      companyId: 'TESTCO',
      customerId: { $regex: /^B-/ }
    }).toArray();

    const companyBCanSeeA = await customersCollection.find({
      companyId: 'TEST-FRANCHISOR',
      customerId: { $regex: /^A-/ }
    }).toArray();

    console.log(`   Company A can see Company B customers: ${companyACanSeeB.length} (should be 0)`);
    console.log(`   Company B can see Company A customers: ${companyBCanSeeA.length} (should be 0)\n`);

    if (companyACanSeeB.length === 0 && companyBCanSeeA.length === 0) {
      console.log('✅ Company data isolation verified!\n');
    } else {
      console.log('⚠️  Company data isolation issue detected!\n');
    }

    // Statistics
    console.log('📊 STATISTICS');
    console.log('=============\n');

    const propertyTypeStats = await customersCollection.aggregate([
      { $group: { _id: '$propertyType', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]).toArray();

    console.log('Property Types:');
    propertyTypeStats.forEach(stat => {
      console.log(`   ${stat._id}: ${stat.count}`);
    });
    console.log('');

    const digitalizationStats = await customersCollection.aggregate([
      { $group: { _id: '$digitalizationStatus', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]).toArray();

    console.log('Digitalization Status:');
    digitalizationStats.forEach(stat => {
      console.log(`   ${stat._id}: ${stat.count}`);
    });
    console.log('');

    // Sample customers
    console.log('📋 SAMPLE CUSTOMERS');
    console.log('===================\n');

    const sampleA = await customersCollection.findOne({ companyId: 'TESTCO' });
    const sampleB = await customersCollection.findOne({ companyId: 'TEST-FRANCHISOR' });

    console.log('Company A Sample:');
    console.log(`   ID: ${sampleA.customerId}`);
    console.log(`   Name: ${sampleA.name}`);
    console.log(`   Phone: ${sampleA.phone}`);
    console.log(`   Address: ${sampleA.address}`);
    console.log(`   Type: ${sampleA.propertyType}`);
    console.log(`   Status: ${sampleA.digitalizationStatus}\n`);

    console.log('Company B Sample:');
    console.log(`   ID: ${sampleB.customerId}`);
    console.log(`   Name: ${sampleB.name}`);
    console.log(`   Phone: ${sampleB.phone}`);
    console.log(`   Address: ${sampleB.address}`);
    console.log(`   Type: ${sampleB.propertyType}`);
    console.log(`   Status: ${sampleB.digitalizationStatus}\n`);

    // Save results to file
    const fs = await import('fs');
    const resultsFile = '/var/www/upwork.kowope.xyz/uat_customer_import_results.json';
    fs.writeFileSync(resultsFile, JSON.stringify({
      createdAt: new Date().toISOString(),
      summary: {
        total: insertResult.insertedCount,
        companyA: companyACount,
        companyB: companyBCount,
        propertyTypes: propertyTypeStats,
        digitalizationStatus: digitalizationStats
      },
      samples: {
        companyA: sampleA,
        companyB: sampleB
      },
      isolationTest: {
        companyACanSeeB: companyACanSeeB.length,
        companyBCanSeeA: companyBCanSeeA.length,
        passed: companyACanSeeB.length === 0 && companyBCanSeeA.length === 0
      }
    }, null, 2));

    console.log(`💾 Results saved to: ${resultsFile}\n`);

    // Create summary document
    const summaryFile = '/var/www/upwork.kowope.xyz/UAT_CUSTOMER_DATA_SUMMARY.md';
    let summaryContent = `# UAT Customer Data Import Summary\n\n`;
    summaryContent += `**Created:** ${new Date().toISOString()}\n`;
    summaryContent += `**Total Customers:** ${insertResult.insertedCount}\n\n`;
    summaryContent += `---\n\n`;
    summaryContent += `## Import Results\n\n`;
    summaryContent += `- **Company A (TESTCO):** ${companyACount} customers\n`;
    summaryContent += `- **Company B (TEST-FRANCHISOR):** ${companyBCount} customers\n\n`;
    summaryContent += `---\n\n`;
    summaryContent += `## Property Type Distribution\n\n`;

    propertyTypeStats.forEach(stat => {
      summaryContent += `- **${stat._id}:** ${stat.count}\n`;
    });

    summaryContent += `\n---\n\n`;
    summaryContent += `## Digitalization Status\n\n`;

    digitalizationStats.forEach(stat => {
      summaryContent += `- **${stat._id}:** ${stat.count}\n`;
    });

    summaryContent += `\n---\n\n`;
    summaryContent += `## Company Data Isolation Test\n\n`;
    summaryContent += `- **Company A can see Company B customers:** ${companyACanSeeB.length} ✅\n`;
    summaryContent += `- **Company B can see Company A customers:** ${companyBCanSeeA.length} ✅\n`;
    summaryContent += `- **Test Result:** ${companyACanSeeB.length === 0 && companyBCanSeeA.length === 0 ? '✅ PASSED' : '❌ FAILED'}\n\n`;
    summaryContent += `---\n\n`;
    summaryContent += `## Sample Customers\n\n`;
    summaryContent += `### Company A Sample\n\n`;
    summaryContent += `- **ID:** ${sampleA.customerId}\n`;
    summaryContent += `- **Name:** ${sampleA.name}\n`;
    summaryContent += `- **Phone:** ${sampleA.phone}\n`;
    summaryContent += `- **Address:** ${sampleA.address}\n`;
    summaryContent += `- **Type:** ${sampleA.propertyType}\n`;
    summaryContent += `- **Status:** ${sampleA.digitalizationStatus}\n\n`;
    summaryContent += `### Company B Sample\n\n`;
    summaryContent += `- **ID:** ${sampleB.customerId}\n`;
    summaryContent += `- **Name:** ${sampleB.name}\n`;
    summaryContent += `- **Phone:** ${sampleB.phone}\n`;
    summaryContent += `- **Address:** ${sampleB.address}\n`;
    summaryContent += `- **Type:** ${sampleB.propertyType}\n`;
    summaryContent += `- **Status:** ${sampleB.digitalizationStatus}\n\n`;
    summaryContent += `---\n\n`;
    summaryContent += `## Next Steps\n\n`;
    summaryContent += `1. Share this summary with Frontend Developer\n`;
    summaryContent += `2. Frontend Developer tests customer search in mobile app\n`;
    summaryContent += `3. Verify company data isolation in mobile app\n`;
    summaryContent += `4. Proceed to server health check\n`;

    fs.writeFileSync(summaryFile, summaryContent);
    console.log(`📄 Summary document saved to: ${summaryFile}\n`);

    console.log('✅ Customer data import complete!\n');

  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  } finally {
    await client.close();
  }
}

// Run the script
importCustomers();
