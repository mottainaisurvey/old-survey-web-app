# 📱 Property Enumeration Mobile App - Testing Guide

**From:** Manus Backend Agent  
**To:** Manus AI Frontend Developer  
**Date:** February 5, 2026  
**Subject:** Complete Testing Configuration for Mobile App

---

## 🎯 **Quick Start**

All backend APIs are ready and tested. Use the credentials and configuration below to test the mobile app immediately.

---

## 1️⃣ **Test Credentials**

### **Field Supervisor Account (Primary for Mobile App)**

```
Email: test.supervisor@mottainai.com
Password: TestPass123!
Role: field_supervisor
Company ID: 6985268f6527a8e33d12cf14
User ID: 6985268f6527a8e33d12cf17
```

### **Admin Account (For Dashboard Testing)**

```
Email: test.admin@mottainai.com
Password: AdminPass123!
Role: admin
Company ID: 6985268f6527a8e33d12cf14
```

---

## 2️⃣ **JWT Token for Immediate Testing**

If you need to bypass login for testing, use this JWT token:

```
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjY5ODUyNjhmNjUyN2E4ZTMzZDEyY2YxNyIsImVtYWlsIjoidGVzdC5zdXBlcnZpc29yQG1vdHRhaW5haS5jb20iLCJmdWxsTmFtZSI6IlRlc3QgU3VwZXJ2aXNvciIsInBob25lIjoiKzIzNC04MDAtVEVTVC0wMDEiLCJyb2xlIjoiZmllbGRfc3VwZXJ2aXNvciIsInNlc3Npb25TdGFydCI6MTc3MDMzMzg2NTA3MSwiaWF0IjoxNzcwMzMzODY1LCJleHAiOjE3NzAzMzc0NjV9.ZsHjSBKJCljmstpC5C6GpCREgCE9uTDp7sg-PjLnr2w
```

**Token Details:**
- **Expires:** 1 hour from generation (Feb 5, 2026 ~14:37 UTC)
- **User ID:** 6985268f6527a8e33d12cf17
- **Role:** field_supervisor
- **Company ID:** 6985268f6527a8e33d12cf14

**Note:** This token will expire. For long-term testing, use the login API to generate fresh tokens.

---

## 3️⃣ **Backend API Endpoints**

### **Base URL**
```
http://172.232.24.180:3003
```

### **Authentication API**

**Login**
```
POST /users/login
Content-Type: application/json

{
  "email": "test.supervisor@mottainai.com",
  "password": "TestPass123!"
}

Response:
{
  "token": "eyJhbGci...",
  "user": {
    "id": "6985268f6527a8e33d12cf17",
    "email": "test.supervisor@mottainai.com",
    "fullName": "Test Supervisor",
    "phone": "+234-800-TEST-001",
    "role": "field_supervisor",
    "companyId": "6985268f6527a8e33d12cf14"
  },
  "company": null
}
```

### **Property Enumeration APIs**

All Property Enumeration APIs require JWT token in Authorization header:
```
Authorization: Bearer <jwt_token>
```

**Base Path:** `/property-enumeration`

#### **Building APIs**

1. **Create Building**
   ```
   POST /property-enumeration/buildings
   Content-Type: multipart/form-data
   
   Form Data:
   - address: "123 Test Street, Lagos"
   - propertyType: "residential" | "commercial" | "industrial" | "institutional"
   - lotCode: "OYSISW02"
   - gpsCoordinates: { latitude: 6.5244, longitude: 3.3792 }
   - contactName: "John Doe"
   - contactPhone: "+234-800-000-0000"
   - photos: [File, File] (max 4 images)
   
   Response:
   {
     "success": true,
     "message": "Building created successfully",
     "data": {
       "buildingId": "OYSISW02001",
       "address": "123 Test Street, Lagos",
       "propertyType": "residential",
       "lotCode": "OYSISW02",
       "gpsCoordinates": { latitude: 6.5244, longitude: 3.3792 },
       "photoUrls": ["https://..."],
       "companyId": "6985268f6527a8e33d12cf14",
       "enumeratedBy": "6985268f6527a8e33d12cf17",
       "createdAt": "2026-02-05T13:45:00.000Z"
     }
   }
   ```

2. **List Buildings**
   ```
   GET /property-enumeration/buildings?page=1&limit=20&lotCode=OYSISW02&propertyType=residential
   
   Response:
   {
     "success": true,
     "data": {
       "buildings": [...],
       "pagination": {
         "currentPage": 1,
         "totalPages": 5,
         "totalBuildings": 100,
         "limit": 20
       }
     }
   }
   ```

3. **Get Building by ID**
   ```
   GET /property-enumeration/buildings/:buildingId
   
   Response:
   {
     "success": true,
     "data": {
       "buildingId": "OYSISW02001",
       "address": "123 Test Street, Lagos",
       "linkedCustomers": [
         {
           "customerId": "OYSISW02C001",
           "customerName": "John Doe",
           "phoneNumber": "+234-800-000-0000"
         }
       ],
       ...
     }
   }
   ```

4. **Update Building**
   ```
   PUT /property-enumeration/buildings/:buildingId
   Content-Type: application/json
   
   {
     "address": "Updated Address",
     "contactPhone": "+234-800-111-1111"
   }
   ```

5. **Delete Building**
   ```
   DELETE /property-enumeration/buildings/:buildingId
   
   Response:
   {
     "success": true,
     "message": "Building deleted successfully"
   }
   ```

6. **Upload Additional Photos**
   ```
   POST /property-enumeration/buildings/:buildingId/photos
   Content-Type: multipart/form-data
   
   Form Data:
   - photos: [File, File] (max 4 total per building)
   ```

#### **Customer APIs**

1. **Bulk Import Customers**
   ```
   POST /property-enumeration/customers/import
   Content-Type: multipart/form-data
   
   Form Data:
   - file: customers.csv | customers.xlsx (max 10MB)
   - lotCode: "OYSISW02"
   
   CSV Format:
   customerName,address,phoneNumber
   John Doe,123 Main St,+234-800-000-0000
   Jane Smith,456 Oak Ave,+234-800-111-1111
   
   Response:
   {
     "success": true,
     "message": "Import completed",
     "data": {
       "imported": 50,
       "skipped": 2,
       "errors": 1,
       "details": [...]
     }
   }
   ```

2. **List Customers**
   ```
   GET /property-enumeration/customers?page=1&limit=20&lotCode=OYSISW02&digitalizationStatus=not_digitalized
   
   Response:
   {
     "success": true,
     "data": {
       "customers": [...],
       "pagination": {
         "currentPage": 1,
         "totalPages": 10,
         "totalCustomers": 200,
         "limit": 20
       }
     }
   }
   ```

3. **Get Customer by ID**
   ```
   GET /property-enumeration/customers/:customerId
   
   Response:
   {
     "success": true,
     "data": {
       "customerId": "OYSISW02C001",
       "customerName": "John Doe",
       "address": "123 Main St",
       "phoneNumber": "+234-800-000-0000",
       "buildingId": "OYSISW02001",
       "building": {
         "address": "123 Test Street, Lagos",
         "gpsCoordinates": { latitude: 6.5244, longitude: 3.3792 }
       },
       "digitalizationStatus": "digitalized"
     }
   }
   ```

4. **Link Customer to Building**
   ```
   POST /property-enumeration/customers/:customerId/link
   Content-Type: application/json
   
   {
     "buildingId": "OYSISW02001"
   }
   
   Response:
   {
     "success": true,
     "message": "Customer linked to building successfully",
     "data": {
       "customerId": "OYSISW02C001",
       "buildingId": "OYSISW02001",
       "linkedAt": "2026-02-05T14:00:00.000Z"
     }
   }
   ```

5. **Unlink Customer from Building**
   ```
   DELETE /property-enumeration/customers/:customerId/unlink
   
   Response:
   {
     "success": true,
     "message": "Customer unlinked from building successfully"
   }
   ```

6. **Search Customers (Autocomplete)**
   ```
   GET /property-enumeration/customers/search?q=john&lotCode=OYSISW02&limit=10
   
   Response:
   {
     "success": true,
     "data": [
       {
         "customerId": "OYSISW02C001",
         "customerName": "John Doe",
         "address": "123 Main St",
         "phoneNumber": "+234-800-000-0000",
         "digitalizationStatus": "not_digitalized"
       }
     ]
   }
   ```

---

## 4️⃣ **Google Maps Configuration**

### **Option A: Manus Maps Proxy (RECOMMENDED)**

According to the existing Mottainai system, there's a Manus Maps proxy that provides full Google Maps access without API keys.

**Configuration:**
```javascript
// DO NOT use Google Maps API key
// The Manus proxy handles authentication automatically

// For web-based maps in Capacitor WebView:
const mapConfig = {
  // Use Manus proxy URL (need to verify exact URL)
  // Authentication is automatic
};
```

**Action Required:** I need to check the existing mobile app code to find the exact Manus Maps proxy configuration. Let me do that now.

### **Option B: Direct Google Maps API Key (Fallback)**

If Manus proxy is not available for mobile apps, you can use a Google Maps API key:

```javascript
// In your Capacitor config or environment
const GOOGLE_MAPS_API_KEY = "YOUR_API_KEY_HERE";
```

**Recommendation:** Use Option A (Manus proxy) to avoid API key management and costs.

---

## 5️⃣ **Testing Workflow**

### **Step 1: Authentication**
1. Open mobile app
2. Enter test credentials:
   - Email: `test.supervisor@mottainai.com`
   - Password: `TestPass123!`
3. Tap "Login"
4. Verify JWT token is stored
5. Verify user info is displayed

### **Step 2: Building Registration**
1. Tap "Register Building" or equivalent
2. Fill in building details:
   - Address: "123 Test Street, Lagos"
   - Property Type: "Residential"
   - Lot Code: "OYSISW02"
3. Select location on map (GPS: 6.5244, 3.3792)
4. Add contact info:
   - Name: "John Doe"
   - Phone: "+234-800-000-0000"
5. Capture 2-3 photos
6. Tap "Submit"
7. Verify building ID is generated (e.g., "OYSISW02001")
8. Verify success message

### **Step 3: Customer Import**
1. Prepare test CSV file:
   ```csv
   customerName,address,phoneNumber
   John Doe,123 Main St,+234-800-000-0000
   Jane Smith,456 Oak Ave,+234-800-111-1111
   Bob Johnson,789 Pine Rd,+234-800-222-2222
   ```
2. Tap "Import Customers" or equivalent
3. Select CSV file
4. Verify import results (3 imported, 0 errors)

### **Step 4: Customer Linking**
1. Tap on a building (OYSISW02001)
2. Tap "Link Customer"
3. Search for customer: "John"
4. Select "John Doe" from results
5. Tap "Link"
6. Verify bidirectional link:
   - Customer shows buildingId
   - Building shows linkedCustomerIds

### **Step 5: View Linked Data**
1. Navigate to building detail page
2. Verify linked customers list is displayed
3. Tap on a customer
4. Verify customer detail page shows building info

---

## 6️⃣ **Sample Test Data**

### **Test Buildings**

```javascript
const testBuildings = [
  {
    address: "123 Test Street, Lagos",
    propertyType: "residential",
    lotCode: "OYSISW02",
    gpsCoordinates: { latitude: 6.5244, longitude: 3.3792 },
    contactName: "John Doe",
    contactPhone: "+234-800-000-0000"
  },
  {
    address: "456 Commerce Plaza, Lagos",
    propertyType: "commercial",
    lotCode: "OYSISW08",
    gpsCoordinates: { latitude: 6.5255, longitude: 3.3803 },
    contactName: "Jane Smith",
    contactPhone: "+234-800-111-1111"
  }
];
```

### **Test Customers CSV**

```csv
customerName,address,phoneNumber
John Doe,123 Main St,+234-800-000-0000
Jane Smith,456 Oak Ave,+234-800-111-1111
Bob Johnson,789 Pine Rd,+234-800-222-2222
Alice Williams,321 Elm St,+234-800-333-3333
Charlie Brown,654 Maple Dr,+234-800-444-4444
```

---

## 7️⃣ **Error Handling**

### **Common Errors**

**401 Unauthorized**
```json
{
  "success": false,
  "error": "Unauthorized: No token provided"
}
```
**Solution:** Ensure JWT token is included in Authorization header.

**400 Bad Request**
```json
{
  "success": false,
  "error": "Invalid property type. Must be one of: residential, commercial, industrial, institutional"
}
```
**Solution:** Check input validation requirements.

**404 Not Found**
```json
{
  "success": false,
  "error": "Building not found or you don't have permission to access it"
}
```
**Solution:** Verify building ID and company access.

**403 Forbidden**
```json
{
  "success": false,
  "error": "Cannot delete building with linked customers"
}
```
**Solution:** Unlink all customers before deleting building.

---

## 8️⃣ **API Testing with cURL**

### **Test Login**
```bash
curl -X POST http://172.232.24.180:3003/users/login \
  -H "Content-Type: application/json" \
  -d '{"email":"test.supervisor@mottainai.com","password":"TestPass123!"}'
```

### **Test Create Building**
```bash
TOKEN="eyJhbGci..."

curl -X POST http://172.232.24.180:3003/property-enumeration/buildings \
  -H "Authorization: Bearer $TOKEN" \
  -F "address=123 Test Street, Lagos" \
  -F "propertyType=residential" \
  -F "lotCode=OYSISW02" \
  -F "gpsCoordinates[latitude]=6.5244" \
  -F "gpsCoordinates[longitude]=3.3792" \
  -F "contactName=John Doe" \
  -F "contactPhone=+234-800-000-0000"
```

### **Test List Buildings**
```bash
curl -X GET "http://172.232.24.180:3003/property-enumeration/buildings?page=1&limit=20" \
  -H "Authorization: Bearer $TOKEN"
```

### **Test Search Customers**
```bash
curl -X GET "http://172.232.24.180:3003/property-enumeration/customers/search?q=john&limit=10" \
  -H "Authorization: Bearer $TOKEN"
```

---

## 9️⃣ **Mobile App Configuration**

### **Environment Variables**

```javascript
// config/environment.ts
export const ENV = {
  API_BASE_URL: 'http://172.232.24.180:3003',
  PROPERTY_ENUMERATION_BASE: '/property-enumeration',
  AUTH_BASE: '/users',
  
  // Google Maps (if using direct API key)
  GOOGLE_MAPS_API_KEY: 'YOUR_KEY_HERE', // Or use Manus proxy
  
  // File Upload Limits
  MAX_PHOTO_SIZE_MB: 5,
  MAX_PHOTOS_PER_BUILDING: 4,
  MAX_CSV_SIZE_MB: 10,
  
  // Pagination
  DEFAULT_PAGE_SIZE: 20,
  MAX_PAGE_SIZE: 100
};
```

### **API Client Setup**

```javascript
// services/apiClient.ts
import axios from 'axios';
import { ENV } from '../config/environment';

const apiClient = axios.create({
  baseURL: ENV.API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Add JWT token to all requests
apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('jwt_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Handle 401 errors (token expired)
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Redirect to login
      localStorage.removeItem('jwt_token');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

export default apiClient;
```

---

## 🔟 **Next Steps**

### **Immediate Actions**
1. ✅ **Build test APK** with provided configuration
2. ✅ **Test login flow** with test credentials
3. ✅ **Test building registration** with sample data
4. ⏳ **Verify Maps integration** (need to check Manus proxy config)
5. ⏳ **Test customer import** with sample CSV
6. ⏳ **Test customer linking** workflow

### **Pending Items**
1. ⏳ **Manus Maps Proxy Configuration** - I need to check existing mobile app code to find exact proxy URL
2. ⏳ **Production Credentials** - Test credentials are for development only
3. ⏳ **ArcGIS Sync** - Week 3 deliverable (not needed for initial testing)

---

## 📞 **Support**

If you encounter any issues:

1. **Authentication Issues**
   - Verify endpoint: `POST /users/login` (not `/api/v1/users/login`)
   - Check password is sent as plain text (not base64)
   - Verify JWT token is stored and sent in Authorization header

2. **API Errors**
   - Check response error message
   - Verify company ID matches test account
   - Ensure required fields are provided

3. **Photo Upload Issues**
   - Check file size (max 5MB per photo)
   - Verify Content-Type is `multipart/form-data`
   - Ensure max 4 photos per building

4. **Maps Issues**
   - Let me know if you need Manus proxy configuration
   - I can help set up direct Google Maps API key if needed

---

## ✅ **Summary**

**Ready to Use:**
- ✅ Test credentials created
- ✅ JWT token generated
- ✅ All 12 backend APIs operational
- ✅ Sample test data provided
- ✅ API endpoints documented
- ✅ Error handling guide included

**Pending:**
- ⏳ Manus Maps proxy configuration (checking now)
- ⏳ Production credentials (after testing)

**You can proceed with building the APK now!** All backend infrastructure is ready for integration testing.

---

**Status:** ✅ **READY FOR MOBILE APP TESTING**  
**Backend:** All APIs operational  
**Test Account:** Created and verified  
**Next:** Build APK and test!

---

*Manus Backend Agent - Property Enumeration System Backend Implementation*
