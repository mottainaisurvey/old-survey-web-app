#!/usr/bin/env node
/**
 * Process form submissions since Dec 16 that are missing Zoho invoices
 */
import { MongoClient } from 'mongodb';
import https from 'https';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/arcgis';
const ZOHO_ORG_ID = '854644244';
const BATCH_SIZE = 50;
const RATE_LIMIT_DELAY = 700; // ms between requests
const TEST_MODE = process.argv[2] === '--test';
const TEST_LIMIT = parseInt(process.argv[3]) || 5;

let zohoToken = null;

// Helper: Make HTTPS POST request
function makePostRequest(url, formData, headers = {}) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const postData = formData.toString();
    
    const reqOptions = {
      hostname: urlObj.hostname,
      path: urlObj.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData),
        ...headers
      }
    };
    
    const req = https.request(reqOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve(parsed);
        } catch (e) {
          resolve(data);
        }
      });
    });
    
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

// Get Zoho access token from database
async function getZohoToken(db) {
  const tokenDoc = await db.collection('zohotokens').findOne({}, { sort: { createdAt: -1 } });
  if (!tokenDoc || !tokenDoc.access_token) {
    throw new Error('No Zoho token found in database');
  }
  return tokenDoc.access_token;
}

// Find or create customer by building ID
async function findOrCreateCustomer(buildingId, customerInfo) {
  try {
    // Search for customer by building ID in display name
    const searchUrl = `https://www.zohoapis.com/books/v3/contacts?organization_id=${ZOHO_ORG_ID}`;
    const searchParams = new URLSearchParams({
      search_text: buildingId
    });
    
    const searchResponse = await makePostRequest(
      `${searchUrl}&${searchParams.toString()}`,
      new URLSearchParams(),
      { 'Authorization': `Zoho-oauthtoken ${zohoToken}` }
    );
    
    if (searchResponse.contacts && searchResponse.contacts.length > 0) {
      const customer = searchResponse.contacts[0];
      console.log(`  ✅ Found existing customer: ${customer.contact_id}`);
      return customer.contact_id;
    }
    
    // Create new customer
    console.log(`  📝 Creating new customer...`);
    const createUrl = `https://www.zohoapis.com/books/v3/contacts?organization_id=${ZOHO_ORG_ID}`;
    
    const customerData = {
      contact_name: `${customerInfo.name || 'Customer'} [${buildingId}]`,
      contact_type: 'customer',
      contact_persons: [{
        first_name: customerInfo.name || 'Customer',
        email: customerInfo.email || '',
        phone: customerInfo.phone || ''
      }],
      notes: `Building ID: ${buildingId}`
    };
    
    const createParams = new URLSearchParams({
      JSONString: JSON.stringify(customerData)
    });
    
    const createResponse = await makePostRequest(
      createUrl,
      createParams,
      { 'Authorization': `Zoho-oauthtoken ${zohoToken}` }
    );
    
    if (createResponse.contact) {
      console.log(`  ✅ Created customer: ${createResponse.contact.contact_id}`);
      return createResponse.contact.contact_id;
    }
    
    throw new Error(`Failed to create customer: ${JSON.stringify(createResponse)}`);
    
  } catch (error) {
    console.error(`  ❌ Customer error: ${error.message}`);
    throw error;
  }
}

// Create Zoho invoice
async function createInvoice(customerId, formData) {
  const invoiceUrl = `https://www.zohoapis.com/books/v3/invoices?organization_id=${ZOHO_ORG_ID}`;
  
  // Calculate amount
  const amounts = [
    formData.amount_r1, formData.amount_r2, formData.amount_r3,
    formData.amount_c1, formData.amount_c2, formData.amount_c3
  ].filter(a => a && a > 0);
  const amount = amounts.length > 0 ? amounts[0] : 3000;
  
  const invoiceData = {
    customer_id: customerId,
    date: formData.pick_up_date || new Date().toISOString().split('T')[0],
    line_items: [{
      name: formData.bin_type || 'Waste Collection Service',
      description: `Building: ${formData.buildingId}\nPickup Date: ${formData.pick_up_date || 'N/A'}`,
      rate: amount,
      quantity: parseInt(formData.bin_qty_per_pickup) || 1
    }]
  };
  
  const params = new URLSearchParams({
    JSONString: JSON.stringify(invoiceData)
  });
  
  const response = await makePostRequest(
    invoiceUrl,
    params,
    { 'Authorization': `Zoho-oauthtoken ${zohoToken}` }
  );
  
  if (response.invoice) {
    return response.invoice.invoice_id;
  }
  
  throw new Error(`Failed to create invoice: ${JSON.stringify(response)}`);
}

// Main processing function
async function processInvoices() {
  const client = new MongoClient(MONGODB_URI);
  
  try {
    console.log('='.repeat(80));
    console.log(TEST_MODE ? 'TEST MODE: PROCESS MISSING INVOICES' : 'PROCESS MISSING INVOICES SINCE DEC 16');
    console.log('='.repeat(80));
    if (TEST_MODE) {
      console.log(`⚠️  TEST MODE: Processing only ${TEST_LIMIT} records`);
      console.log('');
    }
    console.log(`Time: ${new Date().toISOString()}`);
    console.log('');
    
    await client.connect();
    console.log('✅ Connected to MongoDB');
    
    const db = client.db('arcgis');
    
    // Get Zoho token
    zohoToken = await getZohoToken(db);
    console.log('✅ Zoho token retrieved');
    
    // Get form submissions without invoices since Dec 16
    const since = new Date('2025-12-16T00:00:00Z');
    const query = {
      createdAt: { $gte: since },
      $or: [{ zohoInvoiceId: null }, { zohoInvoiceId: { $exists: false } }]
    };
    
    const submissions = TEST_MODE 
      ? await db.collection('formsubmissions').find(query).sort({ createdAt: 1 }).limit(TEST_LIMIT).toArray()
      : await db.collection('formsubmissions').find(query).sort({ createdAt: 1 }).toArray();
    
    console.log(`📊 Found ${submissions.length} submissions without invoices`);
    console.log('');
    
    let successCount = 0;
    let failCount = 0;
    const errors = [];
    
    // Process in batches
    for (let i = 0; i < submissions.length; i++) {
      const submission = submissions[i];
      console.log(`⏳ [${i + 1}/${submissions.length}] ${submission.buildingId}`);
      
      try {
        // Find or create customer
        const customerId = await findOrCreateCustomer(
          submission.buildingId,
          {
            name: submission.full_name || submission.fullName,
            email: submission.email,
            phone: submission.phone_number || submission.phone
          }
        );
        
        // Create invoice
        const invoiceId = await createInvoice(customerId, submission);
        console.log(`  ✅ Invoice created: ${invoiceId}`);
        
        // Update form submission
        await db.collection('formsubmissions').updateOne(
          { _id: submission._id },
          { $set: { zohoInvoiceId: invoiceId, quickbookInvoices: invoiceId } }
        );
        
        successCount++;
        
        // Rate limiting
        if (i < submissions.length - 1) {
          await new Promise(resolve => setTimeout(resolve, RATE_LIMIT_DELAY));
        }
        
      } catch (error) {
        console.error(`  ❌ Failed: ${error.message}`);
        failCount++;
        errors.push({ buildingId: submission.buildingId, error: error.message });
      }
      
      // Batch checkpoint
      if ((i + 1) % BATCH_SIZE === 0) {
        console.log('');
        console.log(`📊 Checkpoint: ${successCount} success, ${failCount} failed`);
        console.log('');
      }
    }
    
    console.log('');
    console.log('='.repeat(80));
    console.log('SUMMARY');
    console.log('='.repeat(80));
    console.log(`✅ Success: ${successCount}`);
    console.log(`❌ Failed: ${failCount}`);
    
    if (errors.length > 0) {
      console.log('');
      console.log('Errors:');
      errors.slice(0, 10).forEach((e, i) => {
        console.log(`  ${i + 1}. ${e.buildingId}: ${e.error}`);
      });
      if (errors.length > 10) {
        console.log(`  ... and ${errors.length - 10} more`);
      }
    }
    
  } catch (error) {
    console.error('❌ Fatal error:', error.message);
    process.exit(1);
  } finally {
    await client.close();
    console.log('✅ MongoDB connection closed');
  }
}

// Run
processInvoices();
