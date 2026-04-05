#!/usr/bin/env node
/**
 * Fix the last Jan 19 pickup: 400554 OYSISW08 087
 */
import { MongoClient } from 'mongodb';
import https from 'https';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/arcgis';
const ZOHO_ORG_ID = '854644244';
const BUILDING_ID = '400554 OYSISW08 087';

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

// Main function
async function fixPickup() {
  const client = new MongoClient(MONGODB_URI);
  
  try {
    console.log('='.repeat(80));
    console.log(`FIX LAST JAN 19 PICKUP: ${BUILDING_ID}`);
    console.log('='.repeat(80));
    
    await client.connect();
    console.log('✅ Connected to MongoDB');
    
    const db = client.db('arcgis');
    
    // Get Zoho token
    zohoToken = await getZohoToken(db);
    console.log('✅ Zoho token retrieved');
    
    // Get the form submission
    const submission = await db.collection('formsubmissions').findOne({
      buildingId: BUILDING_ID,
      pickUpDate: {
        $gte: new Date('2026-01-19T00:00:00Z'),
        $lt: new Date('2026-01-20T00:00:00Z')
      }
    });
    
    if (!submission) {
      console.log('❌ Submission not found');
      return;
    }
    
    console.log('✅ Found submission');
    
    // Create customer with "customer" type instead of "business"
    console.log('📝 Creating customer...');
    const createUrl = `https://www.zohoapis.com/books/v3/contacts?organization_id=${ZOHO_ORG_ID}`;
    
    const customerData = {
      contact_name: BUILDING_ID,
      contact_type: 'customer', // Use "customer" instead of "business"
      billing_address: {
        address: BUILDING_ID,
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
    
    if (!createResponse.contact) {
      throw new Error(`Failed to create customer: ${JSON.stringify(createResponse)}`);
    }
    
    const customerId = createResponse.contact.contact_id;
    console.log(`✅ Customer created: ${customerId}`);
    
    // Create invoice
    console.log('📄 Creating invoice...');
    const invoiceUrl = `https://www.zohoapis.com/books/v3/invoices?organization_id=${ZOHO_ORG_ID}`;
    
    const amounts = [
      submission.amount_r1, submission.amount_r2, submission.amount_r3,
      submission.amount_c1, submission.amount_c2, submission.amount_c3
    ].filter(a => a && a > 0);
    const amount = amounts.length > 0 ? amounts[0] : (submission.amount || 3000);
    
    const invoiceData = {
      customer_id: customerId,
      date: submission.pickUpDate ? new Date(submission.pickUpDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      line_items: [{
        name: submission.binType || 'Waste Collection Service',
        description: `Building: ${submission.buildingId}\nPickup Date: ${submission.pickUpDate || 'N/A'}`,
        rate: amount,
        quantity: parseInt(submission.binQuantity) || 1
      }]
    };
    
    const invoiceParams = new URLSearchParams({
      JSONString: JSON.stringify(invoiceData)
    });
    
    const invoiceResponse = await makeRequest(
      invoiceUrl,
      'POST',
      invoiceParams.toString(),
      { 'Authorization': `Zoho-oauthtoken ${zohoToken}` }
    );
    
    if (!invoiceResponse.invoice) {
      throw new Error(`Failed to create invoice: ${JSON.stringify(invoiceResponse)}`);
    }
    
    const invoiceId = invoiceResponse.invoice.invoice_id;
    console.log(`✅ Invoice created: ${invoiceId}`);
    
    // Update form submission
    await db.collection('formsubmissions').updateOne(
      { _id: submission._id },
      { $set: { zohoInvoiceId: invoiceId, quickbookInvoices: invoiceId } }
    );
    console.log('✅ Updated form submission');
    
    console.log('');
    console.log('='.repeat(80));
    console.log('✅ SUCCESS');
    console.log('='.repeat(80));
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  } finally {
    await client.close();
    console.log('✅ MongoDB connection closed');
  }
}

// Run
fixPickup();
