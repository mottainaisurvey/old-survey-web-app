const mongoose = require('mongoose');
require('dotenv').config();

// Company schema
const operationalLotSchema = new mongoose.Schema({
  lotCode: { type: String, required: true },
  lotName: { type: String, required: true },
  paytWebhook: { type: String, required: true },
  monthlyWebhook: { type: String, required: true }
}, { _id: false });

const companySchema = new mongoose.Schema({
  companyId: { type: String, required: true, unique: true },
  companyName: { type: String, required: true },
  operationalLots: [operationalLotSchema],
  active: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const Company = mongoose.model('Company', companySchema);

// Company data
const companies = [
  {
    companyId: 'WAS-061',
    companyName: 'W ABDULSALAM MECH',
    operationalLots: [{
      lotCode: 'WAS-061',
      lotName: 'Main Operations',
      paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_yAgCT0VouP/SPL_kurNJFQScd?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
      monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_yAgCT0VouP/SPL_kurNJFQScd?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
    }]
  },
  {
    companyId: 'SAYOTOM',
    companyName: 'SAYOTOM',
    operationalLots: [{
      lotCode: 'SAY-076',
      lotName: 'Main Operations',
      paytWebhook: 'https://upwork.kowope.xyz/survey//SPL_799Wzjddsq/SPL_mQLOYcUW72?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
      monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_799Wzjddsq/SPL_mQLOYcUW72?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
    }]
  },
  {
    companyId: 'MAIA-RECYCLING',
    companyName: 'MAIA RECYCLING',
    operationalLots: [{
      lotCode: 'HSY-060',
      lotName: 'Main Operations',
      paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_lADnQFWvyg/SPL_wZjvExmdkV?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
      monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_lADnQFWvyg/SPL_wZjvExmdkV?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
    }]
  },
  {
    companyId: 'URBAN-SPIRIT',
    companyName: 'URBAN SPIRIT',
    operationalLots: [{
      lotCode: 'USV-001',
      lotName: 'Main Operations',
      paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_placeholder/SPL_placeholder',
      monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_placeholder/SPL_placeholder'
    }]
  },
  {
    companyId: 'ECO-SOLUTIONS',
    companyName: 'ECO SOLUTIONS',
    operationalLots: [{
      lotCode: 'ECO-220',
      lotName: 'Main Operations',
      paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_kR4eNdhLG4/SPL_eiA4PZ9xo1?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
      monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_kR4eNdhLG4/SPL_eiA4PZ9xo1?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
    }]
  },
  {
    companyId: 'CUMMINGTONITE',
    companyName: 'CUMMINGTONITE',
    operationalLots: [
      {
        lotCode: 'CUM-099',
        lotName: 'Lot 099',
        paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_S3YHfSZcsz/SPL_1uUyTioi1q?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
        monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_S3YHfSZcsz/SPL_1uUyTioi1q?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
      },
      {
        lotCode: 'CUM-415',
        lotName: 'Lot 415',
        paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_S3YHfSZcsz/SPL_1uUyTioi1q?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
        monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_S3YHfSZcsz/SPL_1uUyTioi1q?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
      }
    ]
  },
  {
    companyId: 'MOTTAINAI',
    companyName: 'MOTTAINAI',
    operationalLots: [
      {
        lotCode: 'MOT-027',
        lotName: 'Lot 027',
        paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_Nsr93rsjht/SPL_mgg7sZqlXu?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
        monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_Nsr93rsjht/SPL_mgg7sZqlXu?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
      },
      {
        lotCode: 'MOT-108',
        lotName: 'Lot 108',
        paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_Nsr93rsjht/SPL_mgg7sZqlXu?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
        monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_Nsr93rsjht/SPL_mgg7sZqlXu?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
      }
    ]
  },
  {
    companyId: 'MORTAD',
    companyName: 'MORTAD',
    operationalLots: [{
      lotCode: 'MTD-096',
      lotName: 'Main Operations',
      paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_no21XEbBap/SPL_S62piMSvz2?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
      monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_cPWWkb2z7X/SPL_alCXFXERXC?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
    }]
  },
  {
    companyId: 'AFT-OKULEYE',
    companyName: 'AFT OKULEYE',
    operationalLots: [
      {
        lotCode: 'AFT-221',
        lotName: 'Lot 221',
        paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_w0YL6fTvvq/SPL_X0lAkb1x9Q?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
        monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_w0YL6fTvvq/SPL_X0lAkb1x9Q?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
      },
      {
        lotCode: 'AFT-223',
        lotName: 'Lot 223',
        paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_w0YL6fTvvq/SPL_X0lAkb1x9Q?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
        monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_w0YL6fTvvq/SPL_X0lAkb1x9Q?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
      }
    ]
  },
  {
    companyId: 'TINKUB',
    companyName: 'TINKUB',
    operationalLots: [
      {
        lotCode: 'TKB-052',
        lotName: 'Lot 052',
        paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_euKEWgrIXw/SPL_d7jWsJiDTI?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
        monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_euKEWgrIXw/SPL_d7jWsJiDTI?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
      },
      {
        lotCode: 'TKB-117',
        lotName: 'Lot 117',
        paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_euKEWgrIXw/SPL_d7jWsJiDTI?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
        monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_euKEWgrIXw/SPL_d7jWsJiDTI?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
      }
    ]
  },
  {
    companyId: 'ADESKUNLAR',
    companyName: 'ADESKUNLAR',
    operationalLots: [{
      lotCode: 'ADK-062',
      lotName: 'Main Operations',
      paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_V3OUVHYdnc/SPL_nIl9JYMy1N?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
      monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_V3OUVHYdnc/SPL_nIl9JYMy1N?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
    }]
  },
  {
    companyId: 'DIC',
    companyName: 'DIC',
    operationalLots: [
      {
        lotCode: 'DIC-087',
        lotName: 'Lot 087',
        paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_no21XEbBap/SPL_S62piMSvz2?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
        monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_no21XEbBap/SPL_S62piMSvz2?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
      },
      {
        lotCode: 'DIC-410',
        lotName: 'Lot 410',
        paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_no21XEbBap/SPL_S62piMSvz2?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
        monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_no21XEbBap/SPL_S62piMSvz2?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
      },
      {
        lotCode: 'DIC-413',
        lotName: 'Lot 413',
        paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_no21XEbBap/SPL_S62piMSvz2?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
        monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_no21XEbBap/SPL_S62piMSvz2?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
      }
    ]
  },
  {
    companyId: 'EOA-PEST-CONTROL',
    companyName: 'EOA PEST CONTROL SERVICE',
    operationalLots: [{
      lotCode: 'EOA-414',
      lotName: 'Main Operations',
      paytWebhook: 'https://upwork.kowope.xyz/survey/SPL_5rZ63m0D0I/SPL_sdpOoQL27s?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40',
      monthlyWebhook: 'https://upwork.kowope.xyz/survey/monthly/SPL_5rZ63m0D0I/SPL_sdpOoQL27s?token=dd80897282d266c11a0d97f3f74cb2f7cc7ef8aabc4fc15199251c30bc7b3b40'
    }]
  }
];

async function seedCompanies() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/arcgis');
    console.log('Connected to MongoDB');

    // Clear existing companies
    await Company.deleteMany({});
    console.log('Cleared existing companies');

    // Insert new companies
    await Company.insertMany(companies);
    console.log(`Successfully seeded ${companies.length} companies`);

    // Display summary
    for (const company of companies) {
      console.log(`- ${company.companyName} (${company.companyId}): ${company.operationalLots.length} lot(s)`);
    }

    mongoose.connection.close();
    console.log('\\nDatabase connection closed');
  } catch (error) {
    console.error('Error seeding companies:', error);
    process.exit(1);
  }
}

seedCompanies();
