#!/usr/bin/env node
/**
 * Improved Zoho Books Invoice Creation Script
 * Uses building ID to find existing customers before creating new ones
 * Searches Zoho contacts by building ID in custom field or notes
 */
import { MongoClient } from 'mongodb';
import https from 'https';
import fs from 'fs';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/arcgis';
const ZOHO_API_BASE = 'https://www.zohoapis.com/books/v3';
const ORGANIZATION_ID = '854644244';

// Get parameters
const companyFilter = process.argv[2] || 'ALL';
const batchSize = parseInt(process.argv[3]) || 10;
const dryRun = process.argv[4] === '--dry-run';

console.log('='.repeat(80));
console.log('IMPROVED ZOHO INVOICE CREATION (Building ID Based)');
console.log('='.repeat(80));
console.log(`Company: ${companyFilter}`);
console.log(`Batch Size: ${batchSize}`);
console.log(`Dry Run: ${dryRun ? 'YES' : 'NO'}`);
console.log('='.repeat(80));

// Cache for building ID to Zoho contact ID mapping
const customerCache = new Map();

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

// Search for customer by building ID in Zoho (search in notes/cf_building_id)
async function findCustomerByBuildingId(accessToken, buildingId) {
  // Check cache first
  if (customerCache.has(buildingId)) {
    return customerCache.get(buildingId);
  }
  
  // Search by building ID in contact name or notes
  const searchOptions = {
    hostname: 'www.zohoapis.com',
    path: `/books/v3/contacts?organization_id=${ORGANIZATION_ID}&search_text=${encodeURIComponent(buildingId)}`,
    method: 'GET',
    headers: {
      'Authorization': `Zoho-oauthtoken ${accessToken}`,
      'Content-Type': 'application/json'
    }
  };
  
  try {
    const searchResult = await makeRequest(searchOptions);
    
    if (searchResult.contacts && searchResult.contacts.length > 0) {
      // Found customer with building ID
      const contactId = searchResult.contacts[0].contact_id;
      customerCache.set(buildingId, contactId);
      return contactId;
    }
  } catch (error) {
    console.log(`  ⚠️  Search by building ID failed: ${error.message}`);
  }
  
  return null;
}

// Search for customer by name (fallback)
async function findCustomerByName(accessToken, customerName) {
  const searchOptions = {
    hostname: 'www.zohoapis.com',
    path: `/books/v3/contacts?organization_id=${ORGANIZATION_ID}&contact_name=${encodeURIComponent(customerName)}`,
    method: 'GET',
    headers: {
      'Authorization': `Zoho-oauthtoken ${accessToken}`,
      'Content-Type': 'application/json'
    }
  };
  
  try {
    const searchResult = await makeRequest(searchOptions);
    
    if (searchResult.contacts && searchResult.contacts.length > 0) {
      return searchResult.contacts[0].contact_id;
    }
  } catch (error) {
    // Ignore search errors
  }
  
  return null;
}

// Create new customer with building ID in the name/notes
async function createCustomer(accessToken, customerData, buildingId) {
  const { full_name, email, phone_number, address } = customerData;
  
  // Include building ID in customer name to make it unique and searchable
  const uniqueName = `${full_name || 'Customer'} [${buildingId}]`;
  
  const customerPayload = {
    contact_name: uniqueName,
    contact_type: 'customer',
    notes: `Building ID: ${buildingId}`,
    contact_persons: [],
    billing_address: {
      address: address || 'No address provided',
      city: 'Ibadan',
      state: 'Oyo',
      country: 'Nigeria'
    }
  };
  
  // Add email if valid
  if (email && email !== 'null' && email !== 'null@gmail.com' && email.includes('@')) {
    customerPayload.contact_persons.push({
      email: email,
      phone: (phone_number && phone_number !== 'null' && phone_number.length > 5) ? phone_number : undefined
    });
  }
  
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
  const contactId = createResult.contact.contact_id;
  
  // Cache the result
  customerCache.set(buildingId, contactId);
  
  return contactId;
}

// Find or create customer - prioritize building ID
async function findOrCreateCustomer(accessToken, customerData, buildingId) {
  // Step 1: Search by building ID first
  let customerId = await findCustomerByBuildingId(accessToken, buildingId);
  
  if (customerId) {
    console.log(`  ✅ Found by building ID: ${customerId}`);
    return customerId;
  }
  
  // Step 2: Search by customer name (might find existing customer)
  const customerName = customerData.full_name || 'Unknown Customer';
  customerId = await findCustomerByName(accessToken, customerName);
  
  if (customerId) {
    console.log(`  ✅ Found by name: ${customerId}`);
    customerCache.set(buildingId, customerId);
    return customerId;
  }
  
  // Step 3: Create new customer with building ID in name
  console.log(`  📝 Creating new customer...`);
  customerId = await createCustomer(accessToken, customerData, buildingId);
  console.log(`  ✅ Created: ${customerId}`);
  
  return customerId;
}

// Calculate invoice amount
function calculateAmount(formData) {
  // Check for pre-calculated amounts
  const amounts = [
    formData.amount_r1, formData.amount_r2, formData.amount_r3,
    formData.amount_c1, formData.amount_c2, formData.amount_c3,
    formData.amount_c4, formData.amount_c5, formData.amount_c6
  ].filter(a => a && a > 0);
  
  if (amounts.length > 0) {
    return amounts[0];
  }
  
  // Calculate from bin type and quantity
  const quantity = formData.bin_qty_per_pickup || 1;
  
  // Check residential prices
  if (formData.high_residential_price) return formData.high_residential_price * quantity;
  if (formData.medium_residential_price) return formData.medium_residential_price * quantity;
  if (formData.low_residential_price) return formData.low_residential_price * quantity;
  
  // Check commercial prices
  if (formData.wheelie_bin_price) return formData.wheelie_bin_price * quantity;
  if (formData._1100_litre_mammoth_price) return formData._1100_litre_mammoth_price * quantity;
  
  // Default price
  return 3000 * quantity;
}

// Create invoice in Zoho
async function createZohoInvoice(accessToken, customerId, formData, buildingId) {
  const amount = calculateAmount(formData);
  const quantity = formData.bin_qty_per_pickup || 1;
  const binType = formData.bin_type || '240 LITRE WHEELIE BIN';
  
  const invoiceDate = formData.pick_up_date 
    ? new Date(formData.pick_up_date).toISOString().split('T')[0] 
    : new Date().toISOString().split('T')[0];
  
  const dueDate = formData.pick_up_date
    ? new Date(new Date(formData.pick_up_date).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
    : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  
  const invoicePayload = {
    customer_id: customerId,
    date: invoiceDate,
    due_date: dueDate,
    reference_number: buildingId,
    notes: `Building ID: ${buildingId}\nCustomer: ${formData.full_name || 'N/A'}`,
    line_items: [{
      name: `Waste Collection Service - ${binType}`,
      description: `Monthly waste collection for ${buildingId}`,
      rate: amount / quantity,
      quantity: quantity
    }]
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
    
    const db = client.db('arcgis');
    
    // Get Zoho token
    console.log('🔑 Getting Zoho access token...');
    const accessToken = await getZohoToken(db);
    console.log('✅ Access token retrieved\n');
    
    const failedCollection = db.collection('failedzohoinvoices');
    
    // Query for failed records
    const query = {
      createdAt: {
        $gte: new Date('2025-11-24T00:00:00Z'),
        $lte: new Date('2025-12-16T23:59:59Z')
      },
      status: 'failed'
    };
    
    if (companyFilter !== 'ALL') {
      query.buildingId = { $regex: new RegExp(`^[0-9]+ ${companyFilter} `) };
    }
    
    // Get failed invoices
    const failures = await failedCollection.find(query).toArray();
    console.log(`📊 Found ${failures.length} failed records for ${companyFilter}`);
    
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
        console.log(`   Customer: ${f.formData?.full_name || f.userInfo?.fullName}`);
        console.log(`   Amount: ₦${calculateAmount(f.formData || {})}`);
      });
      return;
    }
    
    // Process in batches
    const results = { success: 0, failed: 0, errors: [] };
    
    console.log(`🚀 Creating invoices in batches of ${batchSize}...\n`);
    
    for (let i = 0; i < Math.min(uniqueFailures.length, batchSize * 10); i++) {
      const failure = uniqueFailures[i];
      
      try {
        console.log(`⏳ [${i+1}/${uniqueFailures.length}] ${failure.buildingId}`);
        
        const formData = failure.formData || {};
        const customerData = {
          full_name: formData.full_name || failure.userInfo?.fullName,
          email: formData.email || failure.userInfo?.email,
          phone_number: formData.phone_number || failure.userInfo?.phone_number,
          address: formData.address
        };
        
        // Find or create customer
        const customerId = await findOrCreateCustomer(accessToken, customerData, failure.buildingId);
        
        // Create invoice
        const invoice = await createZohoInvoice(accessToken, customerId, formData, failure.buildingId);
        
        console.log(`✅ Invoice: ${invoice.invoice_id} (₦${invoice.total})\n`);
        
        // Update database
        await failedCollection.updateOne(
          { _id: failure._id },
          {
            $set: {
              status: 'success',
              zohoInvoiceId: invoice.invoice_id,
              zohoContactId: customerId,
              resolvedAt: new Date(),
              notes: 'Created via building ID script - Dec 16, 2025'
            }
          }
        );
        
        results.success++;
        
        // Rate limiting delay
        await new Promise(resolve => setTimeout(resolve, 800));
        
      } catch (error) {
        console.error(`❌ Error: ${error.message}\n`);
        results.failed++;
        results.errors.push({ buildingId: failure.buildingId, error: error.message });
        
        // Update retry count
        await failedCollection.updateOne(
          { _id: failure._id },
          {
            $inc: { retryCount: 1 },
            $set: { lastRetryAt: new Date(), errorMessage: error.message }
          }
        );
      }
    }
    
    // Summary
    console.log('='.repeat(80));
    console.log('SUMMARY');
    console.log('='.repeat(80));
    console.log(`✅ Success: ${results.success}`);
    console.log(`❌ Failed: ${results.failed}`);
    
    if (results.errors.length > 0) {
      console.log(`\nErrors:`);
      results.errors.slice(0, 10).forEach((e, i) => {
        console.log(`  ${i+1}. ${e.buildingId}: ${e.error}`);
      });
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
