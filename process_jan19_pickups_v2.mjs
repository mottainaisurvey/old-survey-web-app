#!/usr/bin/env node
/**
 * Process Jan 19, 2026 pickups (excluding LASIKA06)
 * Version 2: Creates new customers automatically
 */
import { MongoClient } from 'mongodb';
import https from 'https';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/arcgis';
const ZOHO_ORG_ID = '854644244';
const RATE_LIMIT_DELAY = 700; // ms between requests

let zohoToken = null;

// Helper: Make HTTPS request
function makeRequest(url, method = 'GET', body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    
    const reqOptions = {
      hostname: urlObj.hostname,
      path: urlObj.pathname + urlObj.search,
      method: method,
      headers: headers
    };
    
    if (body) {
      const postData = typeof body === 'string' ? body : JSON.stringify(body);
      reqOptions.headers['Content-Type'] = 'application/x-www-form-urlencoded';
      reqOptions.headers['Content-Length'] = Buffer.byteLength(postData);
    }
    
    const req = https.request(reqOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 400) {
            reject(new Error(`HTTP ${res.statusCode}: ${parsed.message || JSON.stringify(parsed)}`));
          } else {
            resolve(parsed);
          }
        } catch (e) {
          resolve(data);
        }
      });
    });
    
    req.on('error', reject);
    if (body) {
      const postData = typeof body === 'string' ? body : new URLSearchParams(body).toString();
      req.write(postData);
    }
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
async function findOrCreateCustomer(buildingId, customerType) {
  try {
    // Search for existing customer
    const searchUrl = `https://www.zohoapis.com/books/v3/contacts?organization_id=${ZOHO_ORG_ID}&search_text=${encodeURIComponent(buildingId)}`;
    
    const searchResponse = await makeRequest(
      searchUrl,
      'GET',
      null,
      { 'Authorization': `Zoho-oauthtoken ${zohoToken}` }
    );
    
    if (searchResponse.contacts && searchResponse.contacts.length > 0) {
      for (const contact of searchResponse.contacts) {
        if (contact.contact_name && contact.contact_name.includes(buildingId)) {
          // Check if customer is inactive
          if (contact.contact_status === 'inactive') {
            console.log(`  ⚠️  Customer ${contact.contact_id} is inactive - reactivating...`);
            // Reactivate customer
            const activateUrl = `https://www.zohoapis.com/books/v3/contacts/${contact.contact_id}/active?organization_id=${ZOHO_ORG_ID}`;
            await makeRequest(
              activateUrl,
              'POST',
              '',
              { 'Authorization': `Zoho-oauthtoken ${zohoToken}` }
            );
            console.log(`  ✅ Customer reactivated`);
          }
          return contact.contact_id;
        }
      }
    }
    
    // Create new customer
    console.log(`  📝 Creating new customer for ${buildingId}...`);
    const createUrl = `https://www.zohoapis.com/books/v3/contacts?organization_id=${ZOHO_ORG_ID}`;
    
    const customerData = {
      contact_name: buildingId,
      contact_type: customerType === 'commercial' ? 'business' : 'customer',
      billing_address: {
        address: buildingId,
        city: 'Lagos',
        state: 'Lagos',
        country: 'Nigeria'
      }
    };
    
    const params = new URLSearchParams({
      JSONString: JSON.stringify(customerData)
    });
    
    const createResponse = await makeRequest(
      createUrl,
      'POST',
      params.toString(),
      { 'Authorization': `Zoho-oauthtoken ${zohoToken}` }
    );
    
    if (createResponse.contact) {
      console.log(`  ✅ Customer created: ${createResponse.contact.contact_id}`);
      return createResponse.contact.contact_id;
    }
    
    throw new Error(`Failed to create customer: ${JSON.stringify(createResponse)}`);
    
  } catch (error) {
    throw new Error(`Customer lookup/creation failed: ${error.message}`);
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
  const amount = amounts.length > 0 ? amounts[0] : (formData.amount || 3000);
  
  const invoiceData = {
    customer_id: customerId,
    date: formData.pickUpDate ? new Date(formData.pickUpDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
    line_items: [{
      name: formData.binType || 'Waste Collection Service',
      description: `Building: ${formData.buildingId}\nPickup Date: ${formData.pickUpDate || 'N/A'}`,
      rate: amount,
      quantity: parseInt(formData.binQuantity) || 1
    }]
  };
  
  const params = new URLSearchParams({
    JSONString: JSON.stringify(invoiceData)
  });
  
  const response = await makeRequest(
    invoiceUrl,
    'POST',
    params.toString(),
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
    console.log('PROCESS JAN 19 PICKUPS V2 (AUTO-CREATE CUSTOMERS)');
    console.log('='.repeat(80));
    console.log(`Time: ${new Date().toISOString()}`);
    console.log('');
    
    await client.connect();
    console.log('✅ Connected to MongoDB');
    
    const db = client.db('arcgis');
    
    // Get Zoho token
    zohoToken = await getZohoToken(db);
    console.log('✅ Zoho token retrieved');
    
    // Get Jan 19 submissions without invoices (excluding LASIKA06 and Monthly Billing)
    const jan19Start = new Date('2026-01-19T00:00:00Z');
    const jan19End = new Date('2026-01-20T00:00:00Z');
    const submissions = await db.collection('formsubmissions').find({
      pickUpDate: { $gte: jan19Start, $lt: jan19End },
      buildingId: { $not: /LASIKA06/ },
      customerType: { $not: /Monthly Billing/i },
      $or: [{ zohoInvoiceId: null }, { zohoInvoiceId: { $exists: false } }]
    }).sort({ createdAt: 1 }).toArray();
    
    console.log(`📊 Found ${submissions.length} submissions (excluding LASIKA06 and Monthly Billing)`);
    console.log('');
    
    let successCount = 0;
    let failCount = 0;
    const errors = [];
    
    // Process each submission
    for (let i = 0; i < submissions.length; i++) {
      const submission = submissions[i];
      console.log(`⏳ [${i + 1}/${submissions.length}] ${submission.buildingId}`);
      
      try {
        // Find or create customer
        const customerId = await findOrCreateCustomer(submission.buildingId, submission.customerType);
        console.log(`  ✅ Customer ID: ${customerId}`);
        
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
      errors.slice(0, 20).forEach((e, i) => {
        console.log(`  ${i + 1}. ${e.buildingId}: ${e.error}`);
      });
      if (errors.length > 20) {
        console.log(`  ... and ${errors.length - 20} more`);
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
