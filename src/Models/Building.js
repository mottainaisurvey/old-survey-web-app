/**
 * Building Model
 * 
 * Represents an enumerated property in the Property Enumeration System.
 * Field supervisors use the mobile app to register buildings with GPS coordinates,
 * photos, and property details.
 */

import mongoose from 'mongoose';

const buildingSchema = new mongoose.Schema({
  // Unique Building Identifier
  buildingId: {
    type: String,
    required: true,
    unique: true,
    index: true,
    trim: true
  },

  // Address & Location
  address: {
    type: String,
    required: true,
    trim: true
  },
  buildingName: {
    type: String,
    trim: true
  },
  landmarkDescription: {
    type: String,
    trim: true
  },

  // Company & Lot Assignment
  companyId: {
    type: String,
    required: true,
    index: true
  },
  lotCode: {
    type: String,
    required: true,
    index: true,
    trim: true,
    uppercase: true
  },

  // Property Classification
  propertyType: {
    type: String,
    required: true,
    enum: ['Residential', 'Commercial', 'Industrial', 'Mixed-Use'],
    index: true
  },
  numberOfUnits: {
    type: Number,
    required: true,
    default: 1,
    min: 1
  },

  // GPS Coordinates
  gpsLatitude: {
    type: Number,
    required: true,
    min: -90,
    max: 90
  },
  gpsLongitude: {
    type: Number,
    required: true,
    min: -180,
    max: 180
  },
  gpsAccuracy: {
    type: Number, // meters
    min: 0
  },

  // Contact Information
  contactPersonName: {
    type: String,
    trim: true
  },
  contactPhoneNumber: {
    type: String,
    trim: true
  },

  // Photos (S3 URLs)
  photoUrls: {
    type: [String],
    default: [],
    validate: {
      validator: function(v) {
        return v.length <= 4; // Maximum 4 photos
      },
      message: 'Maximum 4 photos allowed per building'
    }
  },

  // Customer Digitalization
  linkedCustomerId: {
    type: String,
    default: null,
    index: true
  },
  linkedCustomerName: {
    type: String,
    default: null
  },
  linkedCustomerIds: {
    type: [String],
    default: [],
    index: true
  },

  // Unit Code & ArcGIS Building Reference
  unitCode: {
    type: String,
    trim: true,
    default: null,
    index: true
  },
  arcgisBuildingId: {
    type: String,
    trim: true,
    default: null,
    index: { sparse: true }
  },
  // Geographic Metadata (B1 fix: populated from Footprint Polygon Layer at registration)
  lgaName: {
    type: String,
    trim: true,
    default: null,
    index: true
  },
  lgaCode: {
    type: String,
    trim: true,
    default: null,
    index: true
  },
  stateCode: {
    type: String,
    trim: true,
    default: null,
    index: true
  },
  country: {
    type: String,
    trim: true,
    default: null
  },
  wardCode: {
    type: String,
    trim: true,
    default: null,
    index: true
  },
  wardName: {
    type: String,
    trim: true,
    default: null
  },
  // Enumeration Metadata
  enumeratorId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true,
    ref: 'User'
  },
  enumeratedAt: {
    type: Date,
    required: true,
    default: Date.now,
    index: -1 // Descending index for recent buildings
  },
  lastUpdatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  lastUpdatedAt: {
    type: Date,
    default: Date.now
  },

  // ArcGIS Integration
  syncedToArcGIS: {
    type: Boolean,
    default: false,
    index: true
  },
  arcgisObjectId: {
    type: Number
  },
  arcgisSyncedAt: {
    type: Date
  },
  arcgisSyncError: {
    type: String
  },

  // Additional Notes
  notes: {
    type: String,
    trim: true
  },

  // Status
  isActive: {
    type: Boolean,
    default: true,
    index: true
  }
}, {
  timestamps: true, // Adds createdAt and updatedAt automatically
  collection: 'buildings'
});

// Compound Indexes for Performance
buildingSchema.index({ companyId: 1, lotCode: 1 });
buildingSchema.index({ companyId: 1, isActive: 1 });
buildingSchema.index({ lotCode: 1, propertyType: 1 });
buildingSchema.index({ syncedToArcGIS: 1, isActive: 1 });
buildingSchema.index({ gpsLatitude: 1, gpsLongitude: 1 });
buildingSchema.index({ companyId: 1, arcgisBuildingId: 1 }, { sparse: true });

// Text Index for Search
buildingSchema.index({ 
  buildingId: 'text', 
  address: 'text', 
  buildingName: 'text',
  landmarkDescription: 'text',
  arcgisBuildingId: 'text'
});

/**
 * Generate unique building ID
 * Format: {LOT_CODE}{SEQUENCE}
 * Example: OYSISW02001 (Lot SW02, Building #001)
 * 
 * FIXED: Now accepts companyId (ObjectId) and lotCode, looks up company code if needed
 */
buildingSchema.statics.generateBuildingId = async function(companyIdOrCode, lotCode) {
  let companyCode = companyIdOrCode;
  
  // If companyIdOrCode is an ObjectId (24 hex chars), look up the company
  if (mongoose.Types.ObjectId.isValid(companyIdOrCode) && companyIdOrCode.length === 24) {
    const Company = mongoose.model('Company');
    const company = await Company.findById(companyIdOrCode);
    
    if (company && company.companyId) {
      // Use company.companyId field (e.g., "OYSISW")
      companyCode = company.companyId;
    } else {
      // Fallback: Use lotCode as prefix if company doesn't have companyId
      companyCode = '';
    }
  }
  
  // Build the search pattern
  // If we have a company code: COMPANYCODELOTCODE###
  // If not: LOTCODE###
  const prefix = companyCode ? `${companyCode}${lotCode}` : lotCode;
  const pattern = `^${prefix}\\d{3}$`;
  
  // Find the highest sequence number for this prefix
  const lastBuilding = await this.findOne({
    buildingId: new RegExp(pattern)
  }).sort({ buildingId: -1 });

  let sequence = 1;
  if (lastBuilding) {
    const lastSequence = parseInt(lastBuilding.buildingId.slice(-3));
    sequence = lastSequence + 1;
  }

  // Format: PREFIX###
  const sequenceStr = sequence.toString().padStart(3, '0');
  return `${prefix}${sequenceStr}`;
};

/**
 * Get buildings by company with pagination
 */
buildingSchema.statics.getByCompany = async function(companyId, options = {}) {
  const {
    page = 1,
    limit = 20,
    lotCode = null,
    propertyType = null,
    isActive = true,
    search = null
  } = options;

  const query = { companyId, isActive };

  if (lotCode) {
    query.lotCode = lotCode;
  }

  if (propertyType) {
    query.propertyType = propertyType;
  }

  if (search) {
    query.$text = { $search: search };
  }

  const skip = (page - 1) * limit;

  const [buildings, total] = await Promise.all([
    this.find(query)
      .sort({ enumeratedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('enumeratorId', 'name email')
      .lean(),
    this.countDocuments(query)
  ]);

  return {
    buildings,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit)
    }
  };
};

/**
 * Get building by ID with company validation
 */
buildingSchema.statics.getByIdAndCompany = async function(buildingId, companyId) {
  return this.findOne({ buildingId, companyId, isActive: true })
    .populate('enumeratorId', 'name email')
    .populate('lastUpdatedBy', 'name email')
    .lean();
};

/**
 * Update building and track changes
 */
buildingSchema.methods.updateBuilding = async function(updates, userId) {
  Object.assign(this, updates);
  this.lastUpdatedBy = userId;
  this.lastUpdatedAt = new Date();
  return this.save();
};

/**
 * Mark building as synced to ArcGIS
 */
buildingSchema.methods.markSynced = async function(arcgisObjectId) {
  this.syncedToArcGIS = true;
  this.arcgisObjectId = arcgisObjectId;
  this.arcgisSyncedAt = new Date();
  this.arcgisSyncError = null;
  return this.save();
};

/**
 * Mark building sync as failed
 */
buildingSchema.methods.markSyncFailed = async function(error) {
  this.syncedToArcGIS = false;
  this.arcgisSyncError = error;
  return this.save();
};

/**
 * Link customer to building
 */
buildingSchema.methods.linkCustomer = async function(customerId) {
  if (!this.linkedCustomerIds.includes(customerId)) {
    this.linkedCustomerIds.push(customerId);
    return this.save();
  }
  return this;
};

/**
 * Unlink customer from building
 */
buildingSchema.methods.unlinkCustomer = async function(customerId) {
  this.linkedCustomerIds = this.linkedCustomerIds.filter(id => id !== customerId);
  return this.save();
};

/**
 * Pre-save middleware to update lastUpdatedAt
 */
buildingSchema.pre('save', function(next) {
  if (this.isModified() && !this.isNew) {
    this.lastUpdatedAt = new Date();
  }
  next();
});

const Building = mongoose.model('Building', buildingSchema);

export default Building;
