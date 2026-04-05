// Test script to simulate various billing types for Zoho Books integration
process.env.ZOHO_ORGANIZATION_ID = '854644244';
process.env.ZOHO_CLIENT_ID = '1000.777ALMBZC841BBH2OUYJ9HU4J66VVK';
process.env.ZOHO_CLIENT_SECRET = '7ec783f8c19aff7e75e860d5baf233dcca846afe13';
process.env.ZOHO_REDIRECT_URI = 'https://upwork.kowope.xyz/oauth';
process.env.ZOHO_BASE_URL = 'https://www.zohoapis.com/books/v3';

import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();
import { createInvoiceZohoBooks } from './src/utils/zohoBooks.js';

/**
 * Test scenarios for different billing types
 */
const testScenarios = [
    {
        name: 'PAYT - Business (120L Wheelie Bin)',
        userInfo: {
            fullName: 'ABC Corporation',
            email: 'abc@business.com',
            phone_number: '+2348011111111'
        },
        formData: {
            customer_type: 'PAYT - Business',
            bin_type: '120 LITRE WHEELIE BIN',
            bin_qty_per_pickup: 1,
            amount: 2000,
            building_id: 'TEST-BUS-001',
            address: '123 Business Street',
            city: 'Lagos',
            state: 'Lagos'
        }
    },
    {
        name: 'PAYT - Business (240L Wheelie Bin)',
        userInfo: {
            fullName: 'XYZ Limited',
            email: 'xyz@company.ng',
            phone_number: '+2348022222222'
        },
        formData: {
            customer_type: 'PAYT - Business',
            bin_type: '240 LITRE WHEELIE BIN',
            bin_qty_per_pickup: 2,
            amount: 12000,  // 6000 * 2
            building_id: 'TEST-BUS-002',
            address: '456 Corporate Avenue',
            city: 'Lagos',
            state: 'Lagos'
        }
    },
    {
        name: 'PAYT - Residential (Low Income)',
        userInfo: {
            fullName: 'John Doe',
            email: 'john.doe@gmail.com',
            phone_number: '+2348033333333'
        },
        formData: {
            customer_type: 'PAYT - Residential',
            bin_type: '120 LITRE WHEELIE BIN',
            bin_qty_per_pickup: 1,
            amount: 1000,  // Low income pricing
            building_id: 'TEST-RES-LOW-001',
            address: '789 Residential Road',
            city: 'Lagos',
            state: 'Lagos'
        }
    },
    {
        name: 'PAYT - Residential (Medium Income)',
        userInfo: {
            fullName: 'Jane Smith',
            email: 'jane.smith@yahoo.com',
            phone_number: '+2348044444444'
        },
        formData: {
            customer_type: 'PAYT - Residential',
            bin_type: '120 LITRE WHEELIE BIN',
            bin_qty_per_pickup: 1,
            amount: 2000,  // Medium income pricing
            building_id: 'TEST-RES-MED-001',
            address: '321 Middle Class Street',
            city: 'Lagos',
            state: 'Lagos'
        }
    },
    {
        name: 'PAYT - Residential (High Income)',
        userInfo: {
            fullName: 'Robert Johnson',
            email: 'robert.j@outlook.com',
            phone_number: '+2348055555555'
        },
        formData: {
            customer_type: 'PAYT - Residential',
            bin_type: '120 LITRE WHEELIE BIN',
            bin_qty_per_pickup: 1,
            amount: 3000,  // High income pricing
            building_id: 'TEST-RES-HIGH-001',
            address: '654 Luxury Estate',
            city: 'Lagos',
            state: 'Lagos'
        }
    },
    {
        name: 'Industrial - 1100L Mammoth',
        userInfo: {
            fullName: 'Industrial Factory Ltd',
            email: 'factory@industrial.com',
            phone_number: '+2348066666666'
        },
        formData: {
            customer_type: 'PAYT - Business',
            bin_type: '1100 LITRE MAMMOTH',
            bin_qty_per_pickup: 1,
            amount: 15000,
            building_id: 'TEST-IND-001',
            address: '987 Industrial Zone',
            city: 'Lagos',
            state: 'Lagos'
        }
    },
    {
        name: 'Construction - 6 CBM Skip Bin',
        userInfo: {
            fullName: 'BuildRight Construction',
            email: 'info@buildright.ng',
            phone_number: '+2348077777777'
        },
        formData: {
            customer_type: 'PAYT - Business',
            bin_type: '6 CBM SKIP BIN',
            bin_qty_per_pickup: 1,
            amount: 50000,
            building_id: 'TEST-CON-001',
            address: '147 Construction Site',
            city: 'Lagos',
            state: 'Lagos'
        }
    },
    {
        name: 'Large Commercial - 10 CBM Skip Bin',
        userInfo: {
            fullName: 'MegaMall Shopping Center',
            email: 'waste@megamall.ng',
            phone_number: '+2348088888888'
        },
        formData: {
            customer_type: 'PAYT - Business',
            bin_type: '10 CBM SKIP BIN',
            bin_qty_per_pickup: 1,
            amount: 150000,
            building_id: 'TEST-COM-001',
            address: '258 Shopping District',
            city: 'Lagos',
            state: 'Lagos'
        }
    },
    {
        name: 'Missing Customer Details (Placeholder)',
        userInfo: {
            fullName: 'Customer - TEST-PLACEHOLDER-001',
            email: 'TEST-PLACEHOLDER-001@placeholder.mottainai.ng',
            phone_number: '+234000000000'
        },
        formData: {
            customer_type: 'PAYT - Business',
            bin_type: '120 LITRE WHEELIE BIN',
            bin_qty_per_pickup: 1,
            amount: 2000,
            building_id: 'TEST-PLACEHOLDER-001',
            address: '',
            city: '',
            state: ''
        }
    }
];

/**
 * Run all test scenarios
 */
async function runBillingTypeTests() {
    try {
        console.log('='.repeat(80));
        console.log('ZOHO BOOKS INTEGRATION - BILLING TYPE TESTS');
        console.log('='.repeat(80));
        console.log(`\nTesting ${testScenarios.length} different billing scenarios...\n`);
        
        console.log(`[Test] Connecting to MongoDB...`);
        await mongoose.connect(process.env.MONGODB_URI);
        console.log(`[Test] Connected successfully\n`);
        
        const results = [];
        
        for (let i = 0; i < testScenarios.length; i++) {
            const scenario = testScenarios[i];
            console.log('─'.repeat(80));
            console.log(`\n[${i + 1}/${testScenarios.length}] Testing: ${scenario.name}`);
            console.log('─'.repeat(80));
            
            console.log(`Customer: ${scenario.userInfo.fullName}`);
            console.log(`Email: ${scenario.userInfo.email}`);
            console.log(`Phone: ${scenario.userInfo.phone_number}`);
            console.log(`Type: ${scenario.formData.customer_type}`);
            console.log(`Bin: ${scenario.formData.bin_type} x ${scenario.formData.bin_qty_per_pickup}`);
            console.log(`Amount: ₦${scenario.formData.amount.toLocaleString()}`);
            
            try {
                const zohoResponse = await createInvoiceZohoBooks(scenario.userInfo, scenario.formData);
                
                if (!zohoResponse || !zohoResponse.invoice) {
                    throw new Error('Invoice creation failed - no response');
                }
                
                const invoice = zohoResponse.invoice;
                
                console.log(`\n✅ SUCCESS!`);
                console.log(`  Invoice Number: ${invoice.invoice_number}`);
                console.log(`  Invoice ID: ${invoice.invoice_id}`);
                console.log(`  Customer ID: ${invoice.customer_id}`);
                console.log(`  Sub Total: ₦${invoice.sub_total.toLocaleString()}`);
                console.log(`  Total: ₦${invoice.total.toLocaleString()}`);
                console.log(`  Status: ${invoice.status}`);
                
                // Verify amount matches
                const expectedAmount = scenario.formData.amount;
                const actualAmount = parseFloat(invoice.sub_total);
                const amountMatch = Math.abs(expectedAmount - actualAmount) < 0.01;
                
                if (amountMatch) {
                    console.log(`  ✅ Amount verification: PASSED`);
                } else {
                    console.log(`  ⚠️  Amount verification: FAILED (Expected: ₦${expectedAmount}, Got: ₦${actualAmount})`);
                }
                
                results.push({
                    scenario: scenario.name,
                    status: 'SUCCESS',
                    invoiceNumber: invoice.invoice_number,
                    invoiceId: invoice.invoice_id,
                    amount: actualAmount,
                    amountMatch: amountMatch
                });
                
            } catch (error) {
                console.log(`\n❌ FAILED!`);
                console.log(`  Error: ${error.message}`);
                
                if (error.response?.data) {
                    console.log(`  API Error:`, JSON.stringify(error.response.data, null, 2));
                }
                
                results.push({
                    scenario: scenario.name,
                    status: 'FAILED',
                    error: error.message
                });
            }
            
            console.log('');
            
            // Small delay between requests to avoid rate limiting
            if (i < testScenarios.length - 1) {
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
        }
        
        // Print summary
        console.log('='.repeat(80));
        console.log('TEST SUMMARY');
        console.log('='.repeat(80));
        console.log('');
        
        const successCount = results.filter(r => r.status === 'SUCCESS').length;
        const failCount = results.filter(r => r.status === 'FAILED').length;
        const amountMatchCount = results.filter(r => r.amountMatch === true).length;
        
        console.log(`Total Tests: ${results.length}`);
        console.log(`✅ Passed: ${successCount}`);
        console.log(`❌ Failed: ${failCount}`);
        console.log(`✅ Amount Verification: ${amountMatchCount}/${successCount}`);
        console.log('');
        
        console.log('Detailed Results:');
        console.log('─'.repeat(80));
        results.forEach((result, index) => {
            const statusIcon = result.status === 'SUCCESS' ? '✅' : '❌';
            const amountIcon = result.amountMatch ? '✅' : '⚠️';
            console.log(`${index + 1}. ${statusIcon} ${result.scenario}`);
            if (result.status === 'SUCCESS') {
                console.log(`   Invoice: ${result.invoiceNumber} (${result.invoiceId})`);
                console.log(`   Amount: ₦${result.amount.toLocaleString()} ${amountIcon}`);
            } else {
                console.log(`   Error: ${result.error}`);
            }
        });
        
        console.log('');
        console.log('='.repeat(80));
        
        if (failCount === 0 && amountMatchCount === successCount) {
            console.log('🎉 ALL TESTS PASSED! Zoho Books integration is working perfectly!');
        } else if (failCount === 0) {
            console.log('⚠️  All invoices created but some amounts don\'t match');
        } else {
            console.log('⚠️  Some tests failed. Review errors above.');
        }
        
        console.log('='.repeat(80));
        
        process.exit(failCount === 0 ? 0 : 1);
        
    } catch (error) {
        console.error(`\n❌ Test suite error:`, error.message);
        console.error(error.stack);
        process.exit(1);
    } finally {
        await mongoose.connection.close();
    }
}

runBillingTypeTests();
