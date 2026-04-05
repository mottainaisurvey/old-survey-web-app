import mongoose from 'mongoose';
import bcrypt from 'bcrypt';

// Connect to MongoDB
await mongoose.connect('mongodb://127.0.0.1:27017/arcgis');

console.log('✅ Connected to MongoDB');

// Define User schema (matching existing schema)
const userSchema = new mongoose.Schema({
    fullName: {
        type: String,
        required: true
    },
    email: {
        type: String,
        required: true
    },
    phone: {
        type: String,
        required: true,
        default: ""
    },
    password: {
        type: String,
        required: true
    },
    role: {
        type: String,
        required: true,
        default: "user"
    },
    companyId: {
        type: String,
        required: false,
        default: null
    },
    name: {
        type: String,
        required: false
    },
    username: {
        type: String,
        required: false
    }
}, {
    timestamps: true
});

const User = mongoose.model('User', userSchema);

// Get or create test company
const companySchema = new mongoose.Schema({
    name: String,
    email: String,
    phone: String,
    address: String,
    createdAt: { type: Date, default: Date.now }
});

const Company = mongoose.model('Company', companySchema);

// Check if test company exists
let testCompany = await Company.findOne({ name: 'Test Company' });

if (!testCompany) {
    testCompany = new Company({
        name: 'Test Company',
        email: 'test@mottainai.com',
        phone: '+234-800-TEST-001',
        address: 'Test Address, Lagos, Nigeria'
    });
    await testCompany.save();
    console.log('✅ Created test company:', testCompany._id);
} else {
    console.log('✅ Test company already exists:', testCompany._id);
}

// Check if test user already exists
const existingUser = await User.findOne({ email: 'test.supervisor@mottainai.com' });

if (existingUser) {
    console.log('⚠️  Test user already exists!');
    console.log('Email:', existingUser.email);
    console.log('Role:', existingUser.role);
    console.log('Company ID:', existingUser.companyId);
    
    // Update password to known value
    const hashedPassword = await bcrypt.hash('TestPass123!', 10);
    existingUser.password = hashedPassword;
    existingUser.role = 'field_supervisor';
    existingUser.companyId = testCompany._id.toString();
    await existingUser.save();
    console.log('✅ Updated test user password and role');
} else {
    // Create test user
    const hashedPassword = await bcrypt.hash('TestPass123!', 10);
    
    const testUser = new User({
        fullName: 'Test Supervisor',
        email: 'test.supervisor@mottainai.com',
        phone: '+234-800-TEST-001',
        password: hashedPassword,
        role: 'field_supervisor',
        companyId: testCompany._id.toString(),
        name: 'Test Supervisor',
        username: 'test.supervisor'
    });

    await testUser.save();
    console.log('✅ Created test user successfully!');
}

// Also create an admin test user
const existingAdmin = await User.findOne({ email: 'test.admin@mottainai.com' });

if (existingAdmin) {
    console.log('⚠️  Test admin already exists!');
    const hashedPassword = await bcrypt.hash('AdminPass123!', 10);
    existingAdmin.password = hashedPassword;
    existingAdmin.role = 'admin';
    existingAdmin.companyId = testCompany._id.toString();
    await existingAdmin.save();
    console.log('✅ Updated test admin password and role');
} else {
    const hashedPassword = await bcrypt.hash('AdminPass123!', 10);
    
    const testAdmin = new User({
        fullName: 'Test Admin',
        email: 'test.admin@mottainai.com',
        phone: '+234-800-TEST-002',
        password: hashedPassword,
        role: 'admin',
        companyId: testCompany._id.toString(),
        name: 'Test Admin',
        username: 'test.admin'
    });

    await testAdmin.save();
    console.log('✅ Created test admin successfully!');
}

console.log('\n📋 Test Credentials Created:\n');
console.log('=== Field Supervisor (for mobile app) ===');
console.log('Email: test.supervisor@mottainai.com');
console.log('Password: TestPass123!');
console.log('Role: field_supervisor');
console.log('Company ID:', testCompany._id.toString());
console.log('');
console.log('=== Admin (for dashboard) ===');
console.log('Email: test.admin@mottainai.com');
console.log('Password: AdminPass123!');
console.log('Role: admin');
console.log('Company ID:', testCompany._id.toString());
console.log('');
console.log('✅ All test accounts ready!');

await mongoose.connection.close();
console.log('✅ MongoDB connection closed');
