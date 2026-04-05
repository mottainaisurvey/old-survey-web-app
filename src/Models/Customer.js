/**
 * Customer Model
 * 
 * Represents pre-imported customer data from existing databases.
 * Field supervisors link customers to enumerated buildings during digitalization.
 */

import mongoose from 'mongoose';

const customerSchema = new mongoose.Schema({
  // Unique Customer Identifier
  customerId: {
    type: String,
    required: true,
    unique: true,
    index: true,
    trim: true
  },

  // Customer Information
  customerName: {
    type: String,
    required: true,
    trim: true
  },
  address: {
    type: String,
    required: true,
    trim: true
  },
  phoneNumber: {
    type: String,
    trim: true
  },
  email: {
    type: String,
    trim: true,
    lowercase: true
  },

  // Company & Lot Assignment
  companyId: {
    type: String,
    required: true,
    index: true,
    // ref: 'Company' (removed - companyId is now String)
  },
  lotCode: {
    type: String,
    required: true,
    index: true,
    trim: true,
    uppercase: true
  },

  // Building Link (Digitalization)
  buildingId: {
    type: String,
    index: true,
    trim: true
  },
  // ArcGIS Polygon Identifier — canonical cross-system reference (§11 data contract)
  // Copied from the linked Building's arcgisBuildingId at link time.
  // Null for unlinked customers or buildings without an ArcGIS polygon assignment.
  arcgisBuildingId: {
    type: String,
    index: true,
    sparse: true,
    trim: true
  },
  // Linked Building ID reference (arcgisBuildingId if available, else buildingId)
  linkedBuildingId: {
    type: String,
    index: true,
    sparse: true,
    trim: true
  },
  linkedAt: {
    type: Date
  },
  linkedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  isDigitalized: {
    type: Boolean,
    default: false,
    index: true
  },

  // Customer Classification
  customerType: {
    type: String,
    enum: ['Residential', 'Commercial', 'Industrial'],
    index: true
  },

  // Additional Information
  notes: {
    type: String,
    trim: true
  },

  // Soft Delete Flag
  isActive: {
    type: Boolean,
    default: true,
    index: true
  },

  // Import Metadata
  importedAt: {
    type: Date,
    required: true,
    default: Date.now
  },
  importedBy: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    ref: 'User'
  },
  importBatchId: {
    type: String,
    required: true,
    index: true
  }
}, {
  timestamps: true,
  collection: 'customers'
});

// Compound Indexes for Performance
customerSchema.index({ companyId: 1, isDigitalized: 1 });
customerSchema.index({ companyId: 1, lotCode: 1 });
customerSchema.index({ buildingId: 1, isDigitalized: 1 });
customerSchema.index({ arcgisBuildingId: 1, companyId: 1 }, { sparse: true });

// Text Index for Search
customerSchema.index({ 
  customerName: 'text', 
  address: 'text',
  customerId: 'text'
});

/**
 * Get customers by company with pagination and filters
 */
customerSchema.statics.getByCompany = async function(companyId, options = {}) {
  const {
    page = 1,
    limit = 20,
    lotCode = null,
    isDigitalized = null,
    customerType = null,
    search = null
  } = options;

  const query = { companyId };

  if (lotCode) {
    query.lotCode = lotCode;
  }

  if (isDigitalized !== null) {
    query.isDigitalized = isDigitalized;
  }

  if (customerType) {
    query.customerType = customerType;
  }

  if (search) {
    query.$text = { $search: search };
  }

  const skip = (page - 1) * limit;

  const [customers, total] = await Promise.all([
    this.find(query)
      .sort({ customerName: 1 })
      .skip(skip)
      .limit(limit)
      .populate('linkedBy', 'name email')
      .lean(),
    this.countDocuments(query)
  ]);

  return {
    customers,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit)
    }
  };
};

/**
 * Get customer by ID with company validation
 */
customerSchema.statics.getByIdAndCompany = async function(customerId, companyId) {
  return this.findOne({ customerId, companyId })
    .populate('linkedBy', 'name email')
    .lean();
};

/**
 * Link customer to building
 */
customerSchema.methods.linkToBuilding = async function(buildingId, userId) {
  this.buildingId = buildingId;
  this.linkedAt = new Date();
  this.linkedBy = userId;
  this.isDigitalized = true;
  return this.save();
};

/**
 * Unlink customer from building
 */
customerSchema.methods.unlinkFromBuilding = async function() {
  this.buildingId = null;
  this.linkedAt = null;
  this.linkedBy = null;
  this.isDigitalized = false;
  return this.save();
};

/**
 * Get undigitalized customers count by company
 */
customerSchema.statics.getUndigitalizedCount = async function(companyId, lotCode = null) {
  const query = { companyId, isDigitalized: false };
  if (lotCode) {
    query.lotCode = lotCode;
  }
  return this.countDocuments(query);
};

/**
 * Get customers by building
 */
customerSchema.statics.getByBuilding = async function(buildingId) {
  return this.find({ buildingId, isDigitalized: true })
    .populate('linkedBy', 'name email')
    .lean();
};

/**
 * Import customers in batch
 */
customerSchema.statics.importBatch = async function(customers, importedBy, batchId) {
  const docs = customers.map(customer => ({
    ...customer,
    importedBy,
    importBatchId: batchId,
    importedAt: new Date()
  }));

  return this.insertMany(docs, { ordered: false });
};

const Customer = mongoose.model('Customer', customerSchema);

export default Customer;
