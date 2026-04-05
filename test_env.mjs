import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load .env from the upwork directory
const result = dotenv.config({ path: '/var/www/upwork.kowope.xyz/.env' });

if (result.error) {
  console.error('❌ Error loading .env:', result.error);
  process.exit(1);
}

console.log('✅ .env file loaded successfully');
console.log('');
console.log('=== Zoho Configuration from .env ===');
console.log('ZOHO_CLIENT_ID:', process.env.ZOHO_CLIENT_ID);
console.log('ZOHO_CLIENT_SECRET:', process.env.ZOHO_CLIENT_SECRET?.substring(0, 20) + '...');
console.log('ZOHO_REDIRECT_URI:', process.env.ZOHO_REDIRECT_URI);
console.log('');

// Check if they match the expected values
const expectedClientId = '1000.777ALMBZC841BBH2OUYJ9HU4J66VVK';
const expectedRedirectUri = 'https://upwork.kowope.xyz/oauth';

if (process.env.ZOHO_CLIENT_ID === expectedClientId) {
  console.log('✅ ZOHO_CLIENT_ID matches expected value (NEW credentials)');
} else {
  console.log('❌ ZOHO_CLIENT_ID does NOT match (still using OLD credentials)');
  console.log('   Expected:', expectedClientId);
  console.log('   Got:', process.env.ZOHO_CLIENT_ID);
}

if (process.env.ZOHO_REDIRECT_URI === expectedRedirectUri) {
  console.log('✅ ZOHO_REDIRECT_URI matches expected value');
} else {
  console.log('❌ ZOHO_REDIRECT_URI does NOT match');
  console.log('   Expected:', expectedRedirectUri);
  console.log('   Got:', process.env.ZOHO_REDIRECT_URI);
}
