#!/usr/bin/env node

/**
 * UAT Test Account Creation Script
 * Creates 5 test supervisor accounts for Week 5 UAT
 * 
 * Usage: node create_uat_test_accounts.mjs
 */

import fetch from 'node-fetch';
import { MongoClient, ObjectId } from 'mongodb';

const MONGODB_URI = 'mongodb://127.0.0.1:27017/mottainai';
const API_BASE_URL = 'https://upwork.kowope.xyz';

// Test account specifications
const TEST_ACCOUNTS = [
  {
    email: 'supervisor1@test.com',
    password: 'Test@123',
    name: 'Supervisor One',
    phone: '+2348012345671',
    companyId: 'TESTCO', // Company A
    role: 'supervisor',
    lotCode: 'LOT-UAT-01'
  },
  {
    email: 'supervisor2@test.com',
    password: 'Test@123',
    name: 'Supervisor Two',
    phone: '+2348012345672',
    companyId: 'TESTCO', // Company A
    role: 'supervisor',
    lotCode: 'LOT-UAT-02'
  },
  {
    email: 'supervisor3@test.com',
    password: 'Test@123',
    name: 'Supervisor Three',
    phone: '+2348012345673',
    companyId: 'TESTCO', // Company A
    role: 'supervisor',
    lotCode: 'LOT-UAT-03'
  },
  {
    email: 'supervisor4@test.com',
    password: 'Test@123',
    name: 'Supervisor Four',
    phone: '+2348012345674',
    companyId: 'TEST-FRANCHISOR', // Company B
    role: 'supervisor',
    lotCode: 'LOT-UAT-04'
  },
  {
    email: 'supervisor5@test.com',
    password: 'Test@123',
    name: 'Supervisor Five',
    phone: '+2348012345675',
    companyId: 'TEST-FRANCHISOR', // Company B
    role: 'supervisor',
    lotCode: 'LOT-UAT-05'
  }
];

async function createTestAccounts() {
  console.log('🚀 UAT Test Account Creation Script');
  console.log('=====================================\n');

  const client = new MongoClient(MONGODB_URI);

  try {
    // Connect to MongoDB
    console.log('📊 Connecting to MongoDB...');
    await client.connect();
    const db = client.db('mottainai');
    const usersCollection = db.collection('users');

    console.log('✅ Connected to MongoDB\n');

    const results = [];

    for (const account of TEST_ACCOUNTS) {
      console.log(`\n📝 Creating account: ${account.email}`);

      // Check if user already exists
      const existingUser = await usersCollection.findOne({ email: account.email });

      if (existingUser) {
        console.log(`⚠️  User already exists: ${account.email}`);
        console.log(`   Updating company and lot code...`);

        // Update existing user
        await usersCollection.updateOne(
          { email: account.email },
          {
            $set: {
              companyId: account.companyId,
              role: account.role,
              lotCode: account.lotCode,
              name: account.name,
              phone: account.phone
            }
          }
        );

        results.push({
          email: account.email,
          status: 'updated',
          userId: existingUser._id.toString(),
          companyId: account.companyId,
          lotCode: account.lotCode
        });

        console.log(`✅ Updated: ${account.email}`);
      } else {
        // Create new user via API
        console.log(`   Registering via API...`);

        try {
          const response = await fetch(`${API_BASE_URL}/users/register`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              email: account.email,
              password: account.password,
              fullName: account.name,
              phone: account.phone
            })
          });

          const data = await response.json();

          if (response.ok && data.token) {
            console.log(`✅ Registered: ${account.email}`);

            // Update with company and lot code
            const newUser = await usersCollection.findOne({ email: account.email });

            if (newUser) {
              await usersCollection.updateOne(
                { _id: newUser._id },
                {
                  $set: {
                    companyId: account.companyId,
                    role: account.role,
                    lotCode: account.lotCode
                  }
                }
              );

              console.log(`✅ Assigned to company: ${account.companyId}`);
              console.log(`✅ Assigned lot code: ${account.lotCode}`);

              results.push({
                email: account.email,
                status: 'created',
                userId: newUser._id.toString(),
                companyId: account.companyId,
                lotCode: account.lotCode
              });
            }
          } else {
            console.log(`❌ Failed to register: ${data.error || 'Unknown error'}`);
            results.push({
              email: account.email,
              status: 'failed',
              error: data.error || 'Registration failed'
            });
          }
        } catch (error) {
          console.log(`❌ API Error: ${error.message}`);
          results.push({
            email: account.email,
            status: 'failed',
            error: error.message
          });
        }
      }

      // Test login
      console.log(`   Testing login...`);
      try {
        const loginResponse = await fetch(`${API_BASE_URL}/users/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            email: account.email,
            password: account.password
          })
        });

        const loginData = await loginResponse.json();

        if (loginResponse.ok && loginData.token) {
          console.log(`✅ Login successful`);
          results[results.length - 1].loginTest = 'passed';
          results[results.length - 1].token = loginData.token;
        } else {
          console.log(`⚠️  Login failed: ${loginData.error || 'Unknown error'}`);
          results[results.length - 1].loginTest = 'failed';
        }
      } catch (error) {
        console.log(`⚠️  Login test error: ${error.message}`);
        results[results.length - 1].loginTest = 'error';
      }
    }

    // Summary
    console.log('\n\n📊 SUMMARY');
    console.log('==========\n');

    const created = results.filter(r => r.status === 'created').length;
    const updated = results.filter(r => r.status === 'updated').length;
    const failed = results.filter(r => r.status === 'failed').length;
    const loginPassed = results.filter(r => r.loginTest === 'passed').length;

    console.log(`✅ Created: ${created}`);
    console.log(`🔄 Updated: ${updated}`);
    console.log(`❌ Failed: ${failed}`);
    console.log(`🔐 Login Tests Passed: ${loginPassed}/${results.length}\n`);

    // Credentials table
    console.log('📋 TEST ACCOUNT CREDENTIALS');
    console.log('============================\n');
    console.log('| Email                      | Password  | Company         | Lot Code    |');
    console.log('|----------------------------|-----------|-----------------|-------------|');

    for (const account of TEST_ACCOUNTS) {
      const result = results.find(r => r.email === account.email);
      const status = result?.loginTest === 'passed' ? '✅' : '⚠️';
      console.log(`| ${status} ${account.email.padEnd(24)} | ${account.password.padEnd(9)} | ${account.companyId.padEnd(15)} | ${account.lotCode.padEnd(11)} |`);
    }

    console.log('\n');

    // Save results to file
    const fs = await import('fs');
    const resultsFile = '/var/www/upwork.kowope.xyz/uat_test_accounts_results.json';
    fs.writeFileSync(resultsFile, JSON.stringify({
      createdAt: new Date().toISOString(),
      summary: {
        total: results.length,
        created,
        updated,
        failed,
        loginPassed
      },
      accounts: results
    }, null, 2));

    console.log(`💾 Results saved to: ${resultsFile}\n`);

    // Create credentials file for Frontend Developer
    const credentialsFile = '/var/www/upwork.kowope.xyz/UAT_TEST_CREDENTIALS.md';
    let credentialsContent = `# UAT Test Account Credentials\n\n`;
    credentialsContent += `**Created:** ${new Date().toISOString()}\n`;
    credentialsContent += `**Total Accounts:** ${results.length}\n`;
    credentialsContent += `**Login Tests Passed:** ${loginPassed}/${results.length}\n\n`;
    credentialsContent += `---\n\n`;
    credentialsContent += `## Test Accounts\n\n`;

    for (const account of TEST_ACCOUNTS) {
      const result = results.find(r => r.email === account.email);
      const status = result?.loginTest === 'passed' ? '✅ READY' : '⚠️ CHECK';

      credentialsContent += `### ${account.name} ${status}\n\n`;
      credentialsContent += `- **Email:** \`${account.email}\`\n`;
      credentialsContent += `- **Password:** \`${account.password}\`\n`;
      credentialsContent += `- **Company:** ${account.companyId}\n`;
      credentialsContent += `- **Role:** ${account.role}\n`;
      credentialsContent += `- **Lot Code:** ${account.lotCode}\n`;
      credentialsContent += `- **User ID:** ${result?.userId || 'N/A'}\n`;
      credentialsContent += `- **Status:** ${result?.status || 'unknown'}\n`;
      credentialsContent += `- **Login Test:** ${result?.loginTest || 'not tested'}\n\n`;
    }

    credentialsContent += `---\n\n`;
    credentialsContent += `## Company Assignment\n\n`;
    credentialsContent += `**Company A (TESTCO):**\n`;
    credentialsContent += `- Supervisor 1 (LOT-UAT-01)\n`;
    credentialsContent += `- Supervisor 2 (LOT-UAT-02)\n`;
    credentialsContent += `- Supervisor 3 (LOT-UAT-03)\n\n`;
    credentialsContent += `**Company B (TEST-FRANCHISOR):**\n`;
    credentialsContent += `- Supervisor 4 (LOT-UAT-04)\n`;
    credentialsContent += `- Supervisor 5 (LOT-UAT-05)\n\n`;
    credentialsContent += `---\n\n`;
    credentialsContent += `## API Base URL\n\n`;
    credentialsContent += `\`${API_BASE_URL}\`\n\n`;
    credentialsContent += `---\n\n`;
    credentialsContent += `## Next Steps\n\n`;
    credentialsContent += `1. Share these credentials with Frontend Developer\n`;
    credentialsContent += `2. Frontend Developer tests login in mobile app\n`;
    credentialsContent += `3. Verify company data isolation\n`;
    credentialsContent += `4. Proceed to customer data import\n`;

    fs.writeFileSync(credentialsFile, credentialsContent);
    console.log(`📄 Credentials document saved to: ${credentialsFile}\n`);

    console.log('✅ Test account creation complete!\n');

  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  } finally {
    await client.close();
  }
}

// Run the script
createTestAccounts();
