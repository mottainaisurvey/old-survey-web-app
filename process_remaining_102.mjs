#!/usr/bin/env node
/**
 * Process remaining 102 form submissions with improved customer search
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

// Search for existing customer by building ID
async function searchCustomerByBuildingId(buildingId) {
  try {
    const searchUrl = `https://www.zohoapis.com/books/v3/contacts?organization_id=${ZOHO_ORG_ID}&search_text=${encodeURIComponent(buildingId)}`;
    
    const response = await makeRequest(
      searchUrl,
      'GET',
      null,
      { 'Authorization': `Zoho-oauthtoken ${zohoToken}` }
    );
    
    if (response.contacts && response.contacts.length > 0) {
      // Find exact match
      for (const contact of response.contacts) {
        if (contact.contact_name && contact.contact_name.includes(buildingId)) {
          console.log(`  ✅ Found existing customer: ${contact.contact_id}`);
          return contact.contact_id;
        }
      }
    }
    
    return null;
  } catch (error) {
    console.error(`  ⚠️  Search error: ${error.message}`);
    return null;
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
    console.log('PROCESS REMAINING 102 INVOICES (WITH CUSTOMER SEARCH)');
    console.log('='.repeat(80));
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
    const submissions = await db.collection('formsubmissions').find({
      createdAt: { $gte: since },
      $or: [{ zohoInvoiceId: null }, { zohoInvoiceId: { $exists: false } }]
    }).sort({ createdAt: 1 }).toArray();
    
    console.log(`📊 Found ${submissions.length} submissions without invoices`);
    console.log('');
    
    let successCount = 0;
    let failCount = 0;
    const errors = [];
    
    // Process each submission
    for (let i = 0; i < submissions.length; i++) {
      const submission = submissions[i];
      console.log(`⏳ [${i + 1}/${submissions.length}] ${submission.buildingId}`);
      
      try {
        // Search for existing customer
        let customerId = await searchCustomerByBuildingId(submission.buildingId);
        
        if (!customerId) {
          console.log(`  ⚠️  No existing customer found for ${submission.buildingId}`);
          failCount++;
          errors.push({ buildingId: submission.buildingId, error: 'No existing customer found' });
          continue;
        }
        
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
