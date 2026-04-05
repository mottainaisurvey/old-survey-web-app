/**
 * Patch script: inserts the /buildings/nearby endpoint into propertyEnumeration.js
 * Must be run from /var/www/upwork.kowope.xyz
 */
import fs from 'fs';

const FILE = '/var/www/upwork.kowope.xyz/src/Routes/V1/propertyEnumeration.js';
const BACKUP = FILE + '.bak.' + new Date().toISOString().replace(/[:.]/g, '-').slice(0,19);

// Read current file
let content = fs.readFileSync(FILE, 'utf8');

// Check if already patched
if (content.includes('/buildings/nearby')) {
  console.log('Already patched - /buildings/nearby endpoint exists');
  process.exit(0);
}

// The new endpoint to insert before the GET /buildings/:buildingId route
const NEW_ENDPOINT = `
/**
 * GET /property-enumeration/buildings/nearby
 * Returns building polygons near a GPS coordinate for the mobile map.
 * Uses MongoDB 2dsphere index on the polygon field.
 * 
 * Query params:
 *   lat       - latitude (required)
 *   lon       - longitude (required)
 *   radius    - search radius in km (default: 2, max: 10)
 *   limit     - max results (default: 2000, max: 5000)
 *   companyId - optional company filter
 */
router.get("/buildings/nearby", propertyEnumerationAuth(), async (req, res) => {
  try {
    const { lat, lon, radius = 2, limit = 2000, companyId: qCompanyId } = req.query;

    if (!lat || !lon) {
      return res.status(400).json({ success: false, error: "lat and lon are required" });
    }

    const latNum = parseFloat(lat);
    const lonNum = parseFloat(lon);
    const radiusKm = Math.min(parseFloat(radius) || 2, 10);
    const limitNum = Math.min(parseInt(limit) || 2000, 5000);

    if (isNaN(latNum) || isNaN(lonNum)) {
      return res.status(400).json({ success: false, error: "lat and lon must be valid numbers" });
    }

    // Use native MongoDB driver for $geoWithin query (Mongoose doesn't support 2dsphere on mixed fields)
    const mongoose = (await import('mongoose')).default;
    const db = mongoose.connection.db;
    const col = db.collection('buildings');

    const query = {
      polygon: {
        $geoWithin: {
          $centerSphere: [[lonNum, latNum], radiusKm / 6378.1]
        }
      }
    };

    // Optional company filter
    if (qCompanyId) {
      query.companyId = qCompanyId;
    } else if (req.companyId) {
      query.companyId = req.companyId;
    }

    const buildings = await col
      .find(query, {
        projection: {
          buildingId: 1,
          buildingName: 1,
          address: 1,
          gpsLatitude: 1,
          gpsLongitude: 1,
          areaInMeters: 1,
          polygon: 1,
          lotCode: 1,
          lgaName: 1,
          linkedCustomerIds: 1,
          customers: 1,
          _id: 0
        }
      })
      .limit(limitNum)
      .toArray();

    // Format response in ArcGIS-compatible structure so mobile app needs minimal changes
    const features = buildings.map(b => {
      // Convert GeoJSON Polygon coordinates to ArcGIS rings format
      // GeoJSON: coordinates[0] = [[lon,lat], ...]
      // ArcGIS:  rings = [[[lon,lat], ...]]  (already same order, just different key)
      const rings = b.polygon && b.polygon.coordinates ? b.polygon.coordinates : [];

      return {
        attributes: {
          building_id: b.buildingId,
          business_name: b.buildingName || null,
          address: b.address || null,
          cust_phone: b.customers && b.customers[0] ? b.customers[0].phone || null : null,
          customer_email: b.customers && b.customers[0] ? b.customers[0].email || null : null,
          Zone: b.lgaName || null,
          lot_code: b.lotCode || null,
          area_m2: b.areaInMeters || null,
          socio_economic_groups: null,
        },
        geometry: {
          rings: rings,
          spatialReference: { wkid: 4326 }
        }
      };
    });

    res.json({
      success: true,
      features,
      count: features.length,
      // Also return in ArcGIS FeatureServer format for backward compatibility
      objectIdFieldName: 'building_id',
      globalIdFieldName: '',
      geometryProperties: { shapeAreaFieldName: 'area_m2' },
    });
  } catch (error) {
    console.error("Nearby buildings error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to fetch nearby buildings",
      details: error.message
    });
  }
});

`;

// Insert before the GET /buildings/:buildingId route (line 285)
const INSERT_BEFORE = '/**\n * GET /property-enumeration/buildings/:buildingId';
if (!content.includes(INSERT_BEFORE)) {
  console.error('Could not find insertion point');
  process.exit(1);
}

// Backup
fs.copyFileSync(FILE, BACKUP);
console.log('Backup saved to:', BACKUP);

// Insert
content = content.replace(INSERT_BEFORE, NEW_ENDPOINT + INSERT_BEFORE);
fs.writeFileSync(FILE, content);
console.log('Successfully added /buildings/nearby endpoint');
console.log('Total file size:', content.length, 'chars');
