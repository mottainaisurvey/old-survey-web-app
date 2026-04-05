#!/usr/bin/env node
/**
 * Direct Zoho Books Invoice Creation Script
 * Bypasses Mongoose, uses direct HTTP calls to Zoho API
 */

import { MongoClient } from 'mongodb';
import https from 'https';
import fs from 'fs';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/arcgis';
const ZOHO_API_BASE = 'https://www.zohoapis.com/books/v3';
const ORGANIZATION_ID = '854644244'; // From refreshed OAuth token

// Get parameters
const companyFilter = process.argv[2] || 'ALL';
const batchSize = parseInt(process.argv[3]) || 10;
const dryRun = process.argv[4] === '--dry-run';

console.log('='.repeat(80));
console.log('DIRECT ZOHO INVOICE CREATION');
console.log('='.repeat(80));
console.log(`Company: ${companyFilter}`);
console.log(`Batch Size: ${batchSize}`);
console.log(`Dry Run: ${dryRun ? 'YES' : 'NO'}`);
console.log('='.repeat(80));

// Helper: Make HTTPS request
function makeRequest(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${parsed.message || data}`));
          }
        } catch (e) {
          reject(new Error(`Parse error: ${data}`));
        }
      });
    });
    
    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

// Get Zoho access token
async function getZohoToken(db) {
  const tokensCollection = db.collection('zohotokens');
  const tokenDoc = await tokensCollection.findOne({}, { sort: { createdAt: -1 } });
  
  if (!tokenDoc || !tokenDoc.access_token) {
    throw new Error('No Zoho access token found in database');
  }
  
  return tokenDoc.access_token;
}

// Find or create customer in Zoho
async function findOrCreateCustomer(accessToken, customerData) {
  const { full_name, email, phone_number, address } = customerData;
  
  // Search for existing customer by email or name
  const searchOptions = {
    hostname: 'www.zohoapis.com',
    path: `/books/v3/contacts?organization_id=${ORGANIZATION_ID}&contact_name=${encodeURIComponent(full_name)}`,
    method: 'GET',
    headers: {
      'Authorization': `Zoho-oauthtoken ${accessToken}`,
      'Content-Type': 'application/json'
    }
  };
  
  try {
    const searchResult = await makeRequest(searchOptions);
    
    if (searchResult.contacts && searchResult.contacts.length > 0) {
      console.log(`  ✅ Found existing customer: ${searchResult.contacts[0].contact_id}`);
      return searchResult.contacts[0].contact_id;
    }
  } catch (error) {
    console.log(`  ⚠️  Customer search failed, will create new: ${error.message}`);
  }
  
  // Create new customer
  const customerPayload = {
    contact_name: full_name || 'Unknown Customer',
    contact_type: 'customer',
    contact_persons: email && email !== 'null' ? [{
      email: email,
      phone: phone_number && phone_number !== 'null' ? phone_number : undefined
    }] : [],
    billing_address: {
      address: address || 'No address provided',
      city: 'Lagos',
      state: 'Lagos',
      country: 'Nigeria'
    }
  };
  
  const createOptions = {
    hostname: 'www.zohoapis.com',
    path: `/books/v3/contacts?organization_id=${ORGANIZATION_ID}`,
    method: 'POST',
    headers: {
      'Authorization': `Zoho-oauthtoken ${accessToken}`,
      'Content-Type': 'application/json'
    }
  };
  
  const createResult = await makeRequest(createOptions, JSON.stringify(customerPayload));
  console.log(`  ✅ Created new customer: ${createResult.contact.contact_id}`);
  return createResult.contact.contact_id;
}

// Create invoice in Zoho
async function createZohoInvoice(accessToken, invoiceData) {
  const { customerId, formData, splitCode } = invoiceData;
  
  // Calculate amount based on bin type and quantity
  const binType = formData.bin_type || '240 LITRE WHEELIE BIN';
  const quantity = formData.bin_qty_per_pickup || 1;
  
  // Price mapping (from your system)
  const priceMap = {
    '240 LITRE WHEELIE BIN': 1500,
    '120 LITRE WHEELIE BIN': 1000,
    '660 LITRE WHEELIE BIN': 3500,
    '1100 LITRE WHEELIE BIN': 5000,
    'SKIP BIN': 15000,
    'COMPACTOR': 25000
  };
  
  const unitPrice = priceMap[binType] || 1500;
  const totalAmount = unitPrice * quantity;
  
  // Prepare invoice payload
  const invoicePayload = {
    customer_id: customerId,
    date: formData.pick_up_date ? new Date(formData.pick_up_date).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
    due_date: formData.pick_up_date ? new Date(new Date(formData.pick_up_date).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0] : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    line_items: [{
      name: `Waste Collection - ${binType}`,
      description: `Building: ${formData.building_id}\nType: ${formData.customer_type}\nService: ${formData.incidence_report || 'SERVICED'}`,
      rate: unitPrice,
      quantity: quantity,
      item_order: 1
    }],
    notes: `Split Code: ${splitCode}\nGlobal ID: ${formData.globalid || 'N/A'}\nObject ID: ${formData.objectid || 'N/A'}`,
    terms: 'Payment due within 7 days',
    is_inclusive_tax: false
  };
  
  const createOptions = {
    hostname: 'www.zohoapis.com',
    path: `/books/v3/invoices?organization_id=${ORGANIZATION_ID}`,
    method: 'POST',
    headers: {
      'Authorization': `Zoho-oauthtoken ${accessToken}`,
      'Content-Type': 'application/json'
    }
  };
  
  const result = await makeRequest(createOptions, JSON.stringify(invoicePayload));
  return result.invoice;
}

// Main function
async function main() {
  const client = new MongoClient(MONGODB_URI);
  
  try {
    await client.connect();
    console.log('✅ Connected to MongoDB\n');
    
    const db = client.db();
    const failedCollection = db.collection('failedzohoinvoices');
    
    // Get Zoho access token
    console.log('🔑 Getting Zoho access token...');
    const accessToken = await getZohoToken(db);
    console.log('✅ Access token retrieved\n');
    
    // Build query
    const query = {
      createdAt: {
        $gte: new Date('2025-11-24T00:00:00Z'),
        $lte: new Date('2025-12-05T23:59:59Z')
      },
      status: { $ne: 'success' },
      buildingId: { $not: { $regex: /^[0-9]+ LASIKA06 006$/ } }
    };
    
    if (companyFilter !== 'ALL') {
      query.buildingId = { $regex: new RegExp(`^[0-9]+ ${companyFilter} `) };
    }
    
    // Get failed invoices
    const failures = await failedCollection.find(query).toArray();
    console.log(`📊 Found ${failures.length} failure records for ${companyFilter}`);
    
    // Deduplicate by building ID
    const uniqueFailures = [];
    const seenBuildings = new Set();
    
    for (const failure of failures) {
      if (!seenBuildings.has(failure.buildingId)) {
        seenBuildings.add(failure.buildingId);
        uniqueFailures.push(failure);
      }
    }
    
    console.log(`📋 Unique buildings: ${uniqueFailures.length}\n`);
    
    if (dryRun) {
      console.log('🔍 DRY RUN - Showing sample records:\n');
      uniqueFailures.slice(0, 5).forEach((f, i) => {
        console.log(`${i+1}. ${f.buildingId}`);
        console.log(`   Customer: ${f.formData.full_name}`);
        console.log(`   Bin: ${f.formData.bin_type} x ${f.formData.bin_qty_per_pickup}`);
        console.log(`   Date: ${new Date(f.formData.pick_up_date).toISOString()}\n`);
      });
      return;
    }
    
    // Process in batches
    const results = {
      success: 0,
      failed: 0,
      errors: []
    };
    
    console.log(`🚀 Creating invoices in batches of ${batchSize}...\n`);
    
    for (let i = 0; i < uniqueFailures.length; i += batchSize) {
      const batch = uniqueFailures.slice(i, i + batchSize);
      const batchNum = Math.floor(i / batchSize) + 1;
      const totalBatches = Math.ceil(uniqueFailures.length / batchSize);
      
      console.log('='.repeat(80));
      console.log(`BATCH ${batchNum}/${totalBatches} (${batch.length} invoices)`);
      console.log('='.repeat(80) + '\n');
      
      for (const failure of batch) {
        try {
          console.log(`⏳ ${failure.buildingId}`);
          
          // Find or create customer
          const customerId = await findOrCreateCustomer(accessToken, {
            full_name: failure.formData.full_name || failure.userInfo.fullName,
            email: failure.formData.email,
            phone_number: failure.formData.phone_number,
            address: failure.formData.address
          });
          
          // Create invoice
          const invoice = await createZohoInvoice(accessToken, {
            customerId,
            formData: failure.formData,
            splitCode: failure.splitCode
          });
          
          console.log(`✅ Invoice created: ${invoice.invoice_id}\n`);
          
          // Update database
          await failedCollection.updateOne(
            { _id: failure._id },
            {
              $set: {
                status: 'success',
                zohoInvoiceId: invoice.invoice_id,
                resolvedAt: new Date(),
                notes: 'Created via direct API script - Dec 9, 2025'
              }
            }
          );
          
          results.success++;
          
          // Small delay to avoid rate limiting
          await new Promise(resolve => setTimeout(resolve, 500));
          
        } catch (error) {
          console.error(`❌ Error: ${error.message}\n`);
          results.failed++;
          results.errors.push({
            buildingId: failure.buildingId,
            error: error.message
          });
        }
      }
      
      console.log(`📊 Batch ${batchNum} Summary:`);
      console.log(`  Success: ${results.success}`);
      console.log(`  Failed: ${results.failed}\n`);
      
      // Pause between batches
      if (i + batchSize < uniqueFailures.length) {
        console.log('⏸️  Pausing 5 seconds...\n');
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
    }
    
    // Final summary
    console.log('='.repeat(80));
    console.log('FINAL SUMMARY');
    console.log('='.repeat(80));
    console.log(`✅ Success: ${results.success}`);
    console.log(`❌ Failed: ${results.failed}`);
    console.log(`📊 Total: ${results.success + results.failed}`);
    
    if (results.errors.length > 0) {
      console.log(`\n❌ Errors (${results.errors.length}):`);
      results.errors.forEach((err, i) => {
        console.log(`  ${i+1}. ${err.buildingId}: ${err.error}`);
      });
      
      // Save error log
      const errorLog = {
        company: companyFilter,
        timestamp: new Date().toISOString(),
        errors: results.errors
      };
      fs.writeFileSync(
        `/tmp/invoice_errors_${companyFilter}_${Date.now()}.json`,
        JSON.stringify(errorLog, null, 2)
      );
      console.log('\n💾 Error log saved to /tmp/');
    }
    
  } catch (error) {
    console.error('❌ Fatal Error:', error);
    process.exit(1);
  } finally {
    await client.close();
    console.log('\n✅ MongoDB connection closed');
  }
}

main();
