/**
 * EnumerationSession Model
 * 
 * Tracks field supervisor enumeration sessions for analytics and performance monitoring.
 * Each session records the start/end time, buildings enumerated, and areas covered.
 */

import mongoose from 'mongoose';

const enumerationSessionSchema = new mongoose.Schema({
  // User & Company
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true,
    ref: 'User'
  },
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

  // Session Timing
  startTime: {
    type: Date,
    required: true,
    default: Date.now,
    index: -1 // Descending index for recent sessions
  },
  endTime: {
    type: Date
  },
  durationMinutes: {
    type: Number,
    min: 0
  },

  // Statistics
  buildingsEnumerated: {
    type: Number,
    default: 0,
    min: 0
  },
  customersLinked: {
    type: Number,
    default: 0,
    min: 0
  },
  photosUploaded: {
    type: Number,
    default: 0,
    min: 0
  },
  areasCovered: {
    type: [String],
    default: []
  },

  // GPS Tracking
  startLocation: {
    latitude: {
      type: Number,
      required: true,
      min: -90,
      max: 90
    },
    longitude: {
      type: Number,
      required: true,
      min: -180,
      max: 180
    }
  },
  endLocation: {
    latitude: {
      type: Number,
      min: -90,
      max: 90
    },
    longitude: {
      type: Number,
      min: -180,
      max: 180
    }
  },

  // Session Status
  isActive: {
    type: Boolean,
    default: true,
    index: true
  }
}, {
  timestamps: true,
  collection: 'enumeration_sessions'
});

// Compound Indexes for Performance
enumerationSessionSchema.index({ userId: 1, startTime: -1 });
enumerationSessionSchema.index({ companyId: 1, startTime: -1 });
enumerationSessionSchema.index({ lotCode: 1, startTime: -1 });
enumerationSessionSchema.index({ isActive: 1, startTime: -1 });

/**
 * Start a new enumeration session
 */
enumerationSessionSchema.statics.startSession = async function(userId, companyId, lotCode, startLocation) {
  return this.create({
    userId,
    companyId,
    lotCode,
    startTime: new Date(),
    startLocation,
    isActive: true
  });
};

/**
 * End an active session
 */
enumerationSessionSchema.methods.endSession = async function(endLocation) {
  this.endTime = new Date();
  this.endLocation = endLocation;
  this.isActive = false;
  
  // Calculate duration in minutes
  const durationMs = this.endTime - this.startTime;
  this.durationMinutes = Math.round(durationMs / 60000);
  
  return this.save();
};

/**
 * Increment building count
 */
enumerationSessionSchema.methods.incrementBuildings = async function() {
  this.buildingsEnumerated += 1;
  return this.save();
};

/**
 * Increment customer count
 */
enumerationSessionSchema.methods.incrementCustomers = async function() {
  this.customersLinked += 1;
  return this.save();
};

/**
 * Increment photo count
 */
enumerationSessionSchema.methods.incrementPhotos = async function(count = 1) {
  this.photosUploaded += count;
  return this.save();
};

/**
 * Add area covered
 */
enumerationSessionSchema.methods.addArea = async function(area) {
  if (!this.areasCovered.includes(area)) {
    this.areasCovered.push(area);
    return this.save();
  }
  return this;
};

/**
 * Get active session for user
 */
enumerationSessionSchema.statics.getActiveSession = async function(userId) {
  return this.findOne({ userId, isActive: true })
    .populate('companyId', 'name code')
    .lean();
};

/**
 * Get sessions by user with pagination
 */
enumerationSessionSchema.statics.getByUser = async function(userId, options = {}) {
  const {
    page = 1,
    limit = 20,
    startDate = null,
    endDate = null
  } = options;

  const query = { userId };

  if (startDate || endDate) {
    query.startTime = {};
    if (startDate) {
      query.startTime.$gte = new Date(startDate);
    }
    if (endDate) {
      query.startTime.$lte = new Date(endDate);
    }
  }

  const skip = (page - 1) * limit;

  const [sessions, total] = await Promise.all([
    this.find(query)
      .sort({ startTime: -1 })
      .skip(skip)
      .limit(limit)
      .populate('companyId', 'name code')
      .lean(),
    this.countDocuments(query)
  ]);

  return {
    sessions,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit)
    }
  };
};

/**
 * Get sessions by company with pagination
 */
enumerationSessionSchema.statics.getByCompany = async function(companyId, options = {}) {
  const {
    page = 1,
    limit = 20,
    startDate = null,
    endDate = null,
    lotCode = null
  } = options;

  const query = { companyId };

  if (lotCode) {
    query.lotCode = lotCode;
  }

  if (startDate || endDate) {
    query.startTime = {};
    if (startDate) {
      query.startTime.$gte = new Date(startDate);
    }
    if (endDate) {
      query.startTime.$lte = new Date(endDate);
    }
  }

  const skip = (page - 1) * limit;

  const [sessions, total] = await Promise.all([
    this.find(query)
      .sort({ startTime: -1 })
      .skip(skip)
      .limit(limit)
      .populate('userId', 'name email')
      .lean(),
    this.countDocuments(query)
  ]);

  return {
    sessions,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit)
    }
  };
};

/**
 * Get session statistics by company
 */
enumerationSessionSchema.statics.getCompanyStats = async function(companyId, startDate = null, endDate = null) {
  const matchStage = { companyId: mongoose.Types.ObjectId(companyId) };

  if (startDate || endDate) {
    matchStage.startTime = {};
    if (startDate) {
      matchStage.startTime.$gte = new Date(startDate);
    }
    if (endDate) {
      matchStage.startTime.$lte = new Date(endDate);
    }
  }

  const stats = await this.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: null,
        totalSessions: { $sum: 1 },
        totalBuildings: { $sum: '$buildingsEnumerated' },
        totalCustomers: { $sum: '$customersLinked' },
        totalPhotos: { $sum: '$photosUploaded' },
        avgDuration: { $avg: '$durationMinutes' },
        totalDuration: { $sum: '$durationMinutes' }
      }
    }
  ]);

  return stats.length > 0 ? stats[0] : {
    totalSessions: 0,
    totalBuildings: 0,
    totalCustomers: 0,
    totalPhotos: 0,
    avgDuration: 0,
    totalDuration: 0
  };
};

const EnumerationSession = mongoose.model('EnumerationSession', enumerationSessionSchema);

export default EnumerationSession;
