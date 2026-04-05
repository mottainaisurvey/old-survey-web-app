module.exports = {
  apps: [{
    name: 'mottainai-backend',
    script: './server.js',
    cwd: '/var/www/upwork.kowope.xyz',
    env: {
      NODE_ENV: 'production',
      PAYSTACK_SECRET_KEY: 'PAYSTACK_SECRET_KEY_REDACTED',
      ZOHO_CLIENT_ID: '1000.777ALMBZC841BBH2OUYJ9HU4J66VVK',
      ZOHO_CLIENT_SECRET: '7ec783f8c19aff7e75e860d5baf233dcca846afe13',
      ZOHO_ORGANIZATION_ID: '854644244',
      ZOHO_REDIRECT_URI: 'https://upwork.kowope.xyz/oauth',
      ZOHO_BASE_URL: 'https://www.zohoapis.com/books/v3',
      AWS_ACCESS_KEY_ID: 'AWS_ACCESS_KEY_ID_REDACTED',
      AWS_SECRET_ACCESS_KEY: 'AWS_SECRET_ACCESS_KEY_REDACTED',
      AWS_REGION: 'eu-west-1',
      AWS_BUCKET_NAME: 'mottainai-photos',
      JWT_SECRET: 'mottainai-secret-key-2025',
      PORT: 3006
    }
  }]
};
