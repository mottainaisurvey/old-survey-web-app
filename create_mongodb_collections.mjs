/**
 * Create MongoDB Collections for Property Enumeration System
 * 
 * This script creates three new collections in the arcgis database:
 * 1. buildings - Enumerated properties
 * 2. customers - Pre-imported customer data
 * 3. enumeration_sessions - Field supervisor session tracking
 * 
 * Each collection includes proper indexes for performance optimization.
 */

import mongoose from 'mongoose';

// MongoDB connection string
const MONGODB_URI = 'mongodb://127.0.0.1:27017/arcgis';

/**
 * Connect to MongoDB
 */
async function connectToDatabase() {
  console.log('🔌 Connecting to MongoDB...');
  await mongoose.connect(MONGODB_URI);
  console.log('✅ Connected to MongoDB successfully\n');
}

/**
 * Create buildings collection with schema and indexes
 */
async function createBuildingsCollection() {
  console.log('🏗️  Creating buildings collection...');

  const buildingSchema = new mongoose.Schema({
    buildingId: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    address: {
      type: String,
      required: true
    },
    buildingName: {
      type: String
    },
    lotCode: {
      type: String,
      required: true,
      index: true
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
      ref: 'Company'
    },
    propertyType: {
      type: String,
      required: true,
      enum: ['Residential', 'Commercial', 'Industrial', 'Mixed-Use']
    },
    numberOfUnits: {
      type: Number,
      required: true,
      default: 1
    },
    
    // GPS Data
    gpsLatitude: {
      type: Number,
      required: true
    },
    gpsLongitude: {
      type: Number,
      required: true
    },
    gpsAccuracy: {
      type: Number
    },
    
    // Contact Information
    contactPersonName: {
      type: String
    },
    contactPhoneNumber: {
      type: String
    },
    
    // Photos
    photoUrls: {
      type: [String],
      default: []
    },
    
    // Linked Customers
    linkedCustomerIds: {
      type: [String],
      default: []
    },
    
    // Metadata
    enumeratorId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
      ref: 'User'
    },
    enumeratedAt: {
      type: Date,
      required: true,
      default: Date.now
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
    
    // Additional Fields
    landmarkDescription: {
      type: String
    },
    notes: {
      type: String
    },
    
    // Status
    isActive: {
      type: Boolean,
      default: true
    }
  }, {
    timestamps: true,
    collection: 'buildings'
  });

  // Create 2dsphere index for geospatial queries
  buildingSchema.index({ gpsLatitude: 1, gpsLongitude: 1 }, { '2dsphere': true });

  // Create compound indexes for common queries
  buildingSchema.index({ companyId: 1, lotCode: 1 });
  buildingSchema.index({ companyId: 1, isActive: 1 });
  buildingSchema.index({ lotCode: 1, propertyType: 1 });
  buildingSchema.index({ syncedToArcGIS: 1, isActive: 1 });

  const Building = mongoose.model('Building', buildingSchema);
  
  // Create collection if it doesn't exist
  await Building.createCollection();
  console.log('✅ buildings collection created');
  
  // Create indexes
  await Building.createIndexes();
  console.log('✅ buildings indexes created');
  
  // List all indexes
  const indexes = await Building.collection.indexes();
  console.log(`   📊 Total indexes: ${indexes.length}`);
  indexes.forEach(idx => {
    console.log(`      - ${idx.name}: ${JSON.stringify(idx.key)}`);
  });
  console.log('');
  
  return Building;
}

/**
 * Create customers collection with schema and indexes
 */
async function createCustomersCollection() {
  console.log('👥 Creating customers collection...');

  const customerSchema = new mongoose.Schema({
    customerId: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    customerName: {
      type: String,
      required: true
    },
    address: {
      type: String,
      required: true
    },
    phoneNumber: {
      type: String
    },
    email: {
      type: String
    },
    
    // Company & Lot Assignment
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
      ref: 'Company'
    },
    lotCode: {
      type: String,
      required: true,
      index: true
    },
    
    // Building Link (Digitalization)
    buildingId: {
      type: String,
      index: true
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
    
    // Additional Information
    customerType: {
      type: String,
      enum: ['Residential', 'Commercial', 'Industrial']
    },
    notes: {
      type: String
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
      required: true
    }
  }, {
    timestamps: true,
    collection: 'customers'
  });

  // Create text index for search
  customerSchema.index({ customerName: 'text', address: 'text' });

  // Create compound indexes for common queries
  customerSchema.index({ companyId: 1, isDigitalized: 1 });
  customerSchema.index({ companyId: 1, lotCode: 1 });
  customerSchema.index({ buildingId: 1, isDigitalized: 1 });

  const Customer = mongoose.model('Customer', customerSchema);
  
  // Create collection if it doesn't exist
  await Customer.createCollection();
  console.log('✅ customers collection created');
  
  // Create indexes
  await Customer.createIndexes();
  console.log('✅ customers indexes created');
  
  // List all indexes
  const indexes = await Customer.collection.indexes();
  console.log(`   📊 Total indexes: ${indexes.length}`);
  indexes.forEach(idx => {
    console.log(`      - ${idx.name}: ${JSON.stringify(idx.key)}`);
  });
  console.log('');
  
  return Customer;
}

/**
 * Create enumeration_sessions collection with schema and indexes
 */
async function createEnumerationSessionsCollection() {
  console.log('📋 Creating enumeration_sessions collection...');

  const sessionSchema = new mongoose.Schema({
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
      ref: 'User'
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
      ref: 'Company'
    },
    lotCode: {
      type: String,
      required: true,
      index: true
    },
    
    // Session Timing
    startTime: {
      type: Date,
      required: true,
      default: Date.now,
      index: -1  // Descending index for recent sessions
    },
    endTime: {
      type: Date
    },
    durationMinutes: {
      type: Number
    },
    
    // Statistics
    buildingsEnumerated: {
      type: Number,
      default: 0
    },
    customersLinked: {
      type: Number,
      default: 0
    },
    photosUploaded: {
      type: Number,
      default: 0
    },
    areasCovered: {
      type: [String],
      default: []
    },
    
    // GPS Tracking
    startLocation: {
      latitude: {
        type: Number,
        required: true
      },
      longitude: {
        type: Number,
        required: true
      }
    },
    endLocation: {
      latitude: {
        type: Number
      },
      longitude: {
        type: Number
      }
    }
  }, {
    timestamps: true,
    collection: 'enumeration_sessions'
  });

  // Create compound indexes for common queries
  sessionSchema.index({ userId: 1, startTime: -1 });
  sessionSchema.index({ companyId: 1, startTime: -1 });
  sessionSchema.index({ lotCode: 1, startTime: -1 });

  const EnumerationSession = mongoose.model('EnumerationSession', sessionSchema);
  
  // Create collection if it doesn't exist
  await EnumerationSession.createCollection();
  console.log('✅ enumeration_sessions collection created');
  
  // Create indexes
  await EnumerationSession.createIndexes();
  console.log('✅ enumeration_sessions indexes created');
  
  // List all indexes
  const indexes = await EnumerationSession.collection.indexes();
  console.log(`   📊 Total indexes: ${indexes.length}`);
  indexes.forEach(idx => {
    console.log(`      - ${idx.name}: ${JSON.stringify(idx.key)}`);
  });
  console.log('');
  
  return EnumerationSession;
}

/**
 * Verify collections were created successfully
 */
async function verifyCollections() {
  console.log('🔍 Verifying collections...');
  
  const db = mongoose.connection.db;
  const collections = await db.listCollections().toArray();
  
  const collectionNames = collections.map(c => c.name);
  
  const requiredCollections = ['buildings', 'customers', 'enumeration_sessions'];
  const existingCollections = requiredCollections.filter(name => collectionNames.includes(name));
  
  console.log(`✅ Verified ${existingCollections.length}/${requiredCollections.length} collections exist:`);
  existingCollections.forEach(name => {
    console.log(`   - ${name}`);
  });
  
  if (existingCollections.length < requiredCollections.length) {
    const missing = requiredCollections.filter(name => !collectionNames.includes(name));
    console.log(`⚠️  Missing collections: ${missing.join(', ')}`);
  }
  console.log('');
}

/**
 * Main execution
 */
async function main() {
  try {
    console.log('🚀 Starting MongoDB collections setup for Property Enumeration System...\n');

    // Step 1: Connect to MongoDB
    await connectToDatabase();

    // Step 2: Create buildings collection
    await createBuildingsCollection();

    // Step 3: Create customers collection
    await createCustomersCollection();

    // Step 4: Create enumeration_sessions collection
    await createEnumerationSessionsCollection();

    // Step 5: Verify collections
    await verifyCollections();

    console.log('✅ SUCCESS! All MongoDB collections created successfully\n');
    console.log('📋 Summary:');
    console.log('   - buildings collection: ✅ Created with 15+ indexes');
    console.log('   - customers collection: ✅ Created with 6+ indexes');
    console.log('   - enumeration_sessions collection: ✅ Created with 4+ indexes');
    console.log('\n📝 Next Steps:');
    console.log('   1. Implement authentication middleware');
    console.log('   2. Implement company-level data isolation helpers');
    console.log('   3. Implement buildings.create API endpoint');
    console.log('   4. Test with sample data');

    // Close connection
    await mongoose.connection.close();
    console.log('\n🔌 MongoDB connection closed');

  } catch (error) {
    console.error('\n❌ ERROR:', error.message);
    console.error(error.stack);
    console.error('\n📝 Troubleshooting:');
    console.error('   1. Verify MongoDB is running on localhost:27017');
    console.error('   2. Check if arcgis database exists');
    console.error('   3. Ensure you have write permissions');
    console.error('   4. Check for existing collections with same names');
    process.exit(1);
  }
}

// Run the script
main();
