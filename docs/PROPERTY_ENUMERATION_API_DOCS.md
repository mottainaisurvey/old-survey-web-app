# Property Enumeration System - API Documentation

**Version:** 1.0.0 (Week 1 Deliverables)  
**Base URL:** `http://172.232.24.180:3003`  
**Date:** February 5, 2026

---

## 📋 Overview

The Property Enumeration System provides RESTful APIs for field supervisors to enumerate buildings, digitalize customer databases, and track enumeration sessions. All APIs require JWT authentication and enforce company-level data isolation.

---

## 🔐 Authentication

All Property Enumeration APIs require a valid JWT token in the `Authorization` header.

### Request Header Format
```
Authorization: Bearer <JWT_TOKEN>
```

### Authentication Response Codes
- **401 Unauthorized**: Missing or invalid token
- **403 Forbidden**: Insufficient permissions or company access denied

---

## 📍 API Endpoints

### 1. Create Building

Enumerate a new building with GPS coordinates, photos, and property details.

**Endpoint:** `POST /property-enumeration/buildings`

**Authentication:** Required (admin, field_supervisor)

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `address` | string | ✅ | Full building address |
| `lotCode` | string | ✅ | Lot code (e.g., "SW02") |
| `propertyType` | string | ✅ | One of: `Residential`, `Commercial`, `Industrial`, `Mixed-Use` |
| `numberOfUnits` | number | ✅ | Number of units in building (min: 1) |
| `gpsLatitude` | number | ✅ | GPS latitude (-90 to 90) |
| `gpsLongitude` | number | ✅ | GPS longitude (-180 to 180) |
| `buildingName` | string | ❌ | Optional building name |
| `landmarkDescription` | string | ❌ | Nearby landmarks |
| `contactPersonName` | string | ❌ | Contact person name |
| `contactPhoneNumber` | string | ❌ | Contact phone number |
| `gpsAccuracy` | number | ❌ | GPS accuracy in meters |
| `notes` | string | ❌ | Additional notes |
| `photos` | file[] | ❌ | Up to 4 photos (max 10MB each) |

**Request Example (JSON):**
```json
{
  "address": "123 Broad Street, Lagos Island",
  "lotCode": "SW02",
  "propertyType": "Residential",
  "numberOfUnits": 4,
  "gpsLatitude": 6.4541,
  "gpsLongitude": 3.3947,
  "buildingName": "Sunrise Apartments",
  "contactPersonName": "John Doe",
  "contactPhoneNumber": "+234 801 234 5678",
  "notes": "Corner building, blue gate"
}
```

**Request Example (Multipart Form Data with Photos):**
```bash
curl -X POST http://172.232.24.180:3003/property-enumeration/buildings \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "address=123 Broad Street, Lagos Island" \
  -F "lotCode=SW02" \
  -F "propertyType=Residential" \
  -F "numberOfUnits=4" \
  -F "gpsLatitude=6.4541" \
  -F "gpsLongitude=3.3947" \
  -F "photos=@photo1.jpg" \
  -F "photos=@photo2.jpg"
```

**Success Response (201 Created):**
```json
{
  "success": true,
  "data": {
    "building": {
      "buildingId": "OYSISW02001",
      "address": "123 Broad Street, Lagos Island",
      "buildingName": "Sunrise Apartments",
      "lotCode": "SW02",
      "propertyType": "Residential",
      "numberOfUnits": 4,
      "gpsLatitude": 6.4541,
      "gpsLongitude": 3.3947,
      "photoUrls": [
        "https://s3.amazonaws.com/mottainai-photos/buildings/photo1.jpg",
        "https://s3.amazonaws.com/mottainai-photos/buildings/photo2.jpg"
      ],
      "enumeratedAt": "2026-02-05T22:30:15.123Z",
      "createdAt": "2026-02-05T22:30:15.123Z"
    }
  },
  "message": "Building enumerated successfully"
}
```

**Error Responses:**

**400 Bad Request** - Missing required fields:
```json
{
  "success": false,
  "error": "Missing required fields",
  "details": {
    "required": ["address", "lotCode", "propertyType", "numberOfUnits", "gpsLatitude", "gpsLongitude"],
    "received": ["address", "lotCode"]
  }
}
```

**400 Bad Request** - Invalid property type:
```json
{
  "success": false,
  "error": "Invalid property type",
  "details": {
    "validTypes": ["Residential", "Commercial", "Industrial", "Mixed-Use"],
    "received": "InvalidType"
  }
}
```

**409 Conflict** - Duplicate building ID:
```json
{
  "success": false,
  "error": "Building ID already exists",
  "details": {
    "buildingId": "OYSISW02001"
  }
}
```

---

### 2. List Buildings

Retrieve a paginated list of buildings for the authenticated user's company.

**Endpoint:** `GET /property-enumeration/buildings`

**Authentication:** Required (admin, field_supervisor)

**Query Parameters:**

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `page` | number | ❌ | 1 | Page number (min: 1) |
| `limit` | number | ❌ | 20 | Items per page (max: 100) |
| `lotCode` | string | ❌ | null | Filter by lot code |
| `propertyType` | string | ❌ | null | Filter by property type |
| `search` | string | ❌ | null | Search in buildingId, address, buildingName |

**Request Example:**
```bash
curl -X GET "http://172.232.24.180:3003/property-enumeration/buildings?page=1&limit=20&lotCode=SW02&propertyType=Residential" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

**Success Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "buildings": [
      {
        "buildingId": "OYSISW02001",
        "address": "123 Broad Street, Lagos Island",
        "buildingName": "Sunrise Apartments",
        "lotCode": "SW02",
        "propertyType": "Residential",
        "numberOfUnits": 4,
        "gpsLatitude": 6.4541,
        "gpsLongitude": 3.3947,
        "photoUrls": ["https://s3.amazonaws.com/..."],
        "enumeratorId": {
          "_id": "60d5ec49f1b2c8b1f8e4e1a1",
          "name": "John Supervisor",
          "email": "john@example.com"
        },
        "enumeratedAt": "2026-02-05T22:30:15.123Z",
        "linkedCustomerIds": [],
        "syncedToArcGIS": false,
        "isActive": true,
        "createdAt": "2026-02-05T22:30:15.123Z",
        "updatedAt": "2026-02-05T22:30:15.123Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 45,
      "pages": 3
    }
  }
}
```

**Error Response (401 Unauthorized):**
```json
{
  "success": false,
  "error": "Unauthorized: No token provided"
}
```

---

### 3. Get Building by ID

Retrieve detailed information about a specific building.

**Endpoint:** `GET /property-enumeration/buildings/:buildingId`

**Authentication:** Required (admin, field_supervisor)

**Path Parameters:**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `buildingId` | string | ✅ | Unique building identifier (e.g., "OYSISW02001") |

**Request Example:**
```bash
curl -X GET "http://172.232.24.180:3003/property-enumeration/buildings/OYSISW02001" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

**Success Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "building": {
      "buildingId": "OYSISW02001",
      "address": "123 Broad Street, Lagos Island",
      "buildingName": "Sunrise Apartments",
      "landmarkDescription": "Near City Mall",
      "lotCode": "SW02",
      "companyId": "60d5ec49f1b2c8b1f8e4e1a0",
      "propertyType": "Residential",
      "numberOfUnits": 4,
      "gpsLatitude": 6.4541,
      "gpsLongitude": 3.3947,
      "gpsAccuracy": 5.2,
      "contactPersonName": "John Doe",
      "contactPhoneNumber": "+234 801 234 5678",
      "photoUrls": [
        "https://s3.amazonaws.com/mottainai-photos/buildings/photo1.jpg",
        "https://s3.amazonaws.com/mottainai-photos/buildings/photo2.jpg"
      ],
      "linkedCustomerIds": ["CUST001", "CUST002"],
      "enumeratorId": {
        "_id": "60d5ec49f1b2c8b1f8e4e1a1",
        "name": "John Supervisor",
        "email": "john@example.com"
      },
      "enumeratedAt": "2026-02-05T22:30:15.123Z",
      "lastUpdatedBy": null,
      "lastUpdatedAt": "2026-02-05T22:30:15.123Z",
      "syncedToArcGIS": false,
      "arcgisObjectId": null,
      "arcgisSyncedAt": null,
      "notes": "Corner building, blue gate",
      "isActive": true,
      "createdAt": "2026-02-05T22:30:15.123Z",
      "updatedAt": "2026-02-05T22:30:15.123Z"
    },
    "linkedCustomers": [
      {
        "customerId": "CUST001",
        "customerName": "Jane Smith",
        "address": "Apt 1A, 123 Broad Street",
        "phoneNumber": "+234 802 345 6789",
        "isDigitalized": true,
        "linkedAt": "2026-02-05T23:00:00.000Z"
      }
    ]
  }
}
```

**Error Response (404 Not Found):**
```json
{
  "success": false,
  "error": "Building not found",
  "details": {
    "buildingId": "OYSISW02999"
  }
}
```

---

## 🔒 Security Features

### 1. Company-Level Data Isolation
- All queries automatically filter by the authenticated user's `companyId`
- Users can only access buildings belonging to their company
- Cross-company data leakage is prevented at the database query level

### 2. Role-Based Access Control
- **admin**: Full access to all Property Enumeration APIs
- **field_supervisor**: Can enumerate buildings and view company data
- Other roles: Access denied (403 Forbidden)

### 3. Input Validation
- Required fields are validated before processing
- GPS coordinates are validated for valid ranges
- Property types are restricted to predefined values
- Photo uploads are limited to 4 images per building (max 10MB each)

---

## 📊 Building ID Generation

Building IDs are automatically generated using the format:

```
{COMPANY_CODE}{LOT_CODE}{SEQUENCE}
```

**Example:** `OYSISW02001`
- `OYSI`: Company code (Oyster Integrated Services)
- `SW02`: Lot code
- `001`: Auto-incrementing sequence number

The sequence number is unique per company and lot combination.

---

## 🗄️ Database Collections

### buildings
Stores enumerated building data with GPS coordinates, photos, and metadata.

**Key Fields:**
- `buildingId`: Unique identifier (auto-generated)
- `companyId`: Company reference (for data isolation)
- `lotCode`: Lot assignment
- `gpsLatitude`, `gpsLongitude`: GPS coordinates
- `photoUrls`: S3 URLs for building photos
- `syncedToArcGIS`: ArcGIS sync status
- `isActive`: Soft delete flag

**Indexes:**
- Unique index on `buildingId`
- Compound indexes on `companyId` + `lotCode`
- Geospatial 2dsphere index on GPS coordinates
- Text search index on `buildingId`, `address`, `buildingName`

---

## 🧪 Testing

### Test Authentication
```bash
curl -X GET http://172.232.24.180:3003/property-enumeration/buildings

# Expected Response:
# {"success":false,"error":"Unauthorized: No token provided"}
```

### Test with Valid Token
```bash
curl -X GET http://172.232.24.180:3003/property-enumeration/buildings \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"

# Expected Response (if authenticated):
# {"success":true,"data":{"buildings":[...],"pagination":{...}}}
```

---

## 📝 Notes

### Week 1 Deliverables Status
- ✅ **POST /property-enumeration/buildings** - Create building
- ✅ **GET /property-enumeration/buildings** - List buildings
- ✅ **GET /property-enumeration/buildings/:buildingId** - Get building by ID

### Upcoming Features (Week 2-6)
- Update building details
- Delete building (soft delete)
- Customer digitalization APIs
- Enumeration session tracking
- ArcGIS synchronization
- Photo management
- Bulk import/export

---

## 🚀 Deployment Information

**Server:** 172.232.24.180  
**Port:** 3003  
**Process Manager:** PM2 (mottainai-backend)  
**Database:** MongoDB (localhost:27017/arcgis)  
**File Storage:** AWS S3 (mottainai-photos bucket)

---

## 📞 Support

For technical support or questions about the Property Enumeration System APIs, contact the Manus Backend Agent or refer to the integration documentation.

---

**Last Updated:** February 5, 2026  
**API Version:** 1.0.0 (Week 1)
