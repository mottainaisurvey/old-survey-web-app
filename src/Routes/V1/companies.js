import express from 'express';
import Company from '../../Models/company.js';

const router = express.Router();

// GET /api/v1/companies/pin/:pin - Validate company PIN (mobile app)
router.get('/pin/:pin', async (req, res) => {
  try {
    const { pin } = req.params;
    
    console.log('[PIN Validation GET] Request received:', { pin });
    
    // Validation
    if (!pin) {
      console.log('[PIN Validation GET] Error: PIN is required');
      return res.status(400).json({
        success: false,
        error: 'PIN is required'
      });
    }
    
    // Find company by PIN
    const company = await Company.findOne({ pin: pin.toString(), active: true });
    
    if (!company) {
      console.log('[PIN Validation GET] Error: Invalid PIN -', pin);
      return res.status(401).json({
        success: false,
        error: 'Invalid PIN'
      });
    }
    
    console.log('[PIN Validation GET] Success: Company found -', company.companyName);
    
    // Return company data directly (mobile app might expect this format)
    res.json({
      companyId: company.companyId,
      companyName: company.companyName,
      operationalLots: company.operationalLots,
      pin: company.pin,
      active: company.active
    });
  } catch (error) {
    console.error('[PIN Validation GET] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to validate PIN'
    });
  }
});

// POST /api/v1/companies/validate-pin - Validate company PIN (mobile app)
router.post('/validate-pin', async (req, res) => {
  try {
    const { pin } = req.body;
    
    console.log('[PIN Validation] Request received:', { pin });
    
    // Validation
    if (!pin) {
      console.log('[PIN Validation] Error: PIN is required');
      return res.status(400).json({
        success: false,
        error: 'PIN is required'
      });
    }
    
    // Find company by PIN
    const company = await Company.findOne({ pin: pin.toString(), active: true });
    
    if (!company) {
      console.log('[PIN Validation] Error: Invalid PIN -', pin);
      return res.status(401).json({
        success: false,
        error: 'Invalid PIN'
      });
    }
    
    console.log('[PIN Validation] Success: Company found -', company.companyName);
    
    // Return company data directly (mobile app might expect this format)
    res.json({
      companyId: company.companyId,
      companyName: company.companyName,
      operationalLots: company.operationalLots,
      pin: company.pin,
      active: company.active
    });
  } catch (error) {
    console.error('[PIN Validation] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to validate PIN'
    });
  }
});

// GET /api/v1/companies/active - Get all active companies (mobile app)
router.get('/active', async (req, res) => {
  try {
    const companies = await Company.find({ active: true })
      .select('companyId companyName operationalLots pin')
      .sort({ companyName: 1 });
    
    res.json({
      success: true,
      data: companies
    });
  } catch (error) {
    console.error('Error fetching companies:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch companies'
    });
  }
});

// GET /api/v1/companies - Get all companies (admin)
router.get('/', async (req, res) => {
  try {
    const companies = await Company.find().sort({ companyName: 1 });
    
    res.json({
      success: true,
      data: companies
    });
  } catch (error) {
    console.error('Error fetching companies:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch companies'
    });
  }
});

// GET /api/v1/companies/:id - Get single company
router.get('/:id', async (req, res) => {
  try {
    const company = await Company.findById(req.params.id);
    
    if (company === null) {
      return res.status(404).json({
        success: false,
        error: 'Company not found'
      });
    }
    
    res.json({
      success: true,
      data: company
    });
  } catch (error) {
    console.error('Error fetching company:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch company'
    });
  }
});

// POST /api/v1/companies - Create new company (admin)
router.post('/', async (req, res) => {
  try {
    const { companyId, companyName, operationalLots } = req.body;
    
    // Validation
    if (companyId === undefined || companyName === undefined) {
      return res.status(400).json({
        success: false,
        error: 'Company ID and name are required'
      });
    }
    
    // Check if company ID already exists
    const existing = await Company.findOne({ companyId });
    if (existing !== null) {
      return res.status(400).json({
        success: false,
        error: 'Company ID already exists'
      });
    }
    
    const company = new Company({
      companyId,
      companyName,
      operationalLots: operationalLots || [],
      active: true
    });
    
    await company.save();
    
    res.status(201).json({
      success: true,
      data: company
    });
  } catch (error) {
    console.error('Error creating company:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create company'
    });
  }
});

// PUT /api/v1/companies/:id - Update company (admin)
router.put('/:id', async (req, res) => {
  try {
    const { companyName, operationalLots, active } = req.body;
    
    const company = await Company.findById(req.params.id);
    
    if (company === null) {
      return res.status(404).json({
        success: false,
        error: 'Company not found'
      });
    }
    
    if (companyName !== undefined) company.companyName = companyName;
    if (operationalLots !== undefined) company.operationalLots = operationalLots;
    if (active !== undefined) company.active = active;
    
    await company.save();
    
    res.json({
      success: true,
      data: company
    });
  } catch (error) {
    console.error('Error updating company:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update company'
    });
  }
});

// DELETE /api/v1/companies/:id - Delete company (admin)
router.delete('/:id', async (req, res) => {
  try {
    const company = await Company.findByIdAndDelete(req.params.id);
    
    if (company === null) {
      return res.status(404).json({
        success: false,
        error: 'Company not found'
      });
    }
    
    res.json({
      success: true,
      message: 'Company deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting company:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete company'
    });
  }
});

// GET /api/v1/companies/:companyId/webhook - Get webhook URL
router.get('/:companyId/webhook', async (req, res) => {
  try {
    const { companyId } = req.params;
    const { lotCode, customerType } = req.query;
    
    const company = await Company.findOne({ companyId, active: true });
    
    if (company === null) {
      return res.status(404).json({
        success: false,
        error: 'Company not found'
      });
    }
    
    const lot = company.operationalLots.find(l => l.lotCode === lotCode);
    
    if (lot === undefined) {
      return res.status(404).json({
        success: false,
        error: 'Operational lot not found'
      });
    }
    
    const webhookUrl = customerType === 'monthly' ? lot.monthlyWebhook : lot.paytWebhook;
    
    res.json({
      success: true,
      data: {
        webhookUrl,
        companyId,
        lotCode,
        customerType
      }
    });
  } catch (error) {
    console.error('Error fetching webhook:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch webhook URL'
    });
  }
});

export default router;
