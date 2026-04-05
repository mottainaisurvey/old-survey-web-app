#!/usr/bin/env node

/**
 * Direct test of Zoho Books invoice creation
 * This bypasses the form submission and directly tests Zoho API
 */

import axios from 'axios';

const ZOHO_TOKEN = '1000.c41785f28757dcbefb786693f6be0929.6b5dce0951ef3416b04dc666d0625904';
const ZOHO_ORG_ID = '854644244';
const ZOHO_BASE_URL = 'https://www.zohoapis.com/books/v3';

async function testZohoInvoiceCreation() {
    console.log('🧪 Testing Zoho Books Invoice Creation\n');

    try {
        // Step 1: Create a test customer
        console.log('📝 Step 1: Creating test customer...');
        const customerData = {
            contact_name: 'Test Customer - PAYT',
            company_name: 'Test Company Ltd',
            contact_type: 'customer',
            email: 'test-payt@example.com',
            phone: '+2348012345678',
            billing_address: {
                address: 'Test Address',
                city: 'Ibadan',
                state: 'Oyo',
                country: 'Nigeria'
            }
        };

        const customerResponse = await axios.post(
            `${ZOHO_BASE_URL}/contacts?organization_id=${ZOHO_ORG_ID}`,
            customerData,
            {
                headers: {
                    'Authorization': `Zoho-oauthtoken ${ZOHO_TOKEN}`,
                    'Content-Type': 'application/json'
                }
            }
        );

        console.log('✅ Customer created successfully');
        const customerId = customerResponse.data.contact.contact_id;
        console.log('  Customer ID:', customerId);
        console.log('  Customer Name:', customerResponse.data.contact.contact_name);

        // Step 2: Create an invoice for the customer
        console.log('\n📝 Step 2: Creating invoice...');
        const invoiceData = {
            customer_id: customerId,
            line_items: [
                {
                    name: '240 LITRE WHEELIE BIN',
                    description: 'Waste pickup service - 240L wheelie bin',
                    rate: 6000,
                    quantity: 1
                }
            ],
            notes: 'Test invoice created via API - PAYT customer'
        };

        const invoiceResponse = await axios.post(
            `${ZOHO_BASE_URL}/invoices?organization_id=${ZOHO_ORG_ID}`,
            invoiceData,
            {
                headers: {
                    'Authorization': `Zoho-oauthtoken ${ZOHO_TOKEN}`,
                    'Content-Type': 'application/json'
                }
            }
        );

        console.log('✅ Invoice created successfully');
        console.log('  Invoice ID:', invoiceResponse.data.invoice.invoice_id);
        console.log('  Invoice Number:', invoiceResponse.data.invoice.invoice_number);
        console.log('  Total Amount: ₦', invoiceResponse.data.invoice.total);
        console.log('  Status:', invoiceResponse.data.invoice.status);

        console.log('\n🎉 Test completed successfully!');
        console.log('\n📝 Next Steps:');
        console.log('1. Check your Zoho Books account for the test invoice');
        console.log('2. Invoice Number:', invoiceResponse.data.invoice.invoice_number);
        console.log('3. You can delete this test invoice from Zoho Books');

    } catch (error) {
        console.error('\n❌ Test failed:');
        if (error.response) {
            console.error('  Status:', error.response.status);
            console.error('  Error:', JSON.stringify(error.response.data, null, 2));
        } else {
            console.error('  Error:', error.message);
        }
    }
}

// Run the test
testZohoInvoiceCreation();
