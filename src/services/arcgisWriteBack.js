/**
 * arcgisWriteBack.js
 * Server-side ArcGIS write-back service for Property Enumeration.
 *
 * Implements Section 8.1 of ArcGISWrite-BackGapAnalysis.md (v2.0, 2026-03-25).
 * Updated 2026-03-28: Geographic field enrichment (lga_name, lga_code, state_code,
 *   country, ward_code, ward_name, latitude, longitude) from Footprint Polygon Layer.
 *   Lot_ID format fix (strip "LOT-" prefix). writeBackBuilding now exported and wired.
 *
 * Two operations per building registration:
 *  1. updatePolygon()       — marks the Building Polygon (Footprint) as "Enumerated"
 *  2. upsertCustomerPoint() — creates/updates one customer point per unit in Customer_Layer_gdb
 *
 * Both are fire-and-forget (non-blocking) — callers should not await these.
 * Failures are logged but never thrown so the surveyor's workflow is never interrupted.
 */
import https from 'https';
import { URL, URLSearchParams } from 'url';

// ── ArcGIS Configuration ────────────────────────────────────────────────────
const ARCGIS_USERNAME = process.env.ARCGIS_USERNAME;
const ARCGIS_PASSWORD = process.env.ARCGIS_PASSWORD;
const TOKEN_URL = 'https://www.arcgis.com/sharing/rest/generateToken';

// Layer endpoints
const POLYGON_LAYER_URL =
  'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Nigeria_Building_Footprints/FeatureServer/0';
const CUSTOMER_LAYER_URL =
  'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Customer_Layer_gdb/FeatureServer/0';

// Token cache (valid for ~1 hour)
let _tokenCache = null;
let _tokenExpiry = 0;

// ── HTTP helpers ────────────────────────────────────────────────────────────
function httpsRequest(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: options.method || 'GET',
        headers: options.headers || {},
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch {
            resolve({ raw: data });
          }
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function post(url, params) {
  const body = new URLSearchParams(params).toString();
  return httpsRequest(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(body),
    },
  }, body);
}

// ── Token management ────────────────────────────────────────────────────────
async function getToken() {
  const now = Date.now();
  if (_tokenCache && now < _tokenExpiry) return _tokenCache;
  const r = await post(TOKEN_URL, {
    username: ARCGIS_USERNAME,
    password: ARCGIS_PASSWORD,
    referer: 'https://www.arcgis.com',
    f: 'json',
  });
  if (r.error || !r.token) {
    throw new Error(`ArcGIS token error: ${JSON.stringify(r.error || r)}`);
  }
  _tokenCache = r.token;
  // Expire 5 minutes before ArcGIS says it expires (default ~60 min)
  _tokenExpiry = now + (r.expires ? r.expires - now - 300000 : 55 * 60 * 1000);
  return _tokenCache;
}

// ── Query helper ────────────────────────────────────────────────────────────
async function queryObjectId(layerUrl, where, token) {
  const params = new URLSearchParams({
    where,
    returnIdsOnly: 'true',
    f: 'json',
    token,
  });
  const r = await httpsRequest(`${layerUrl}/query?${params.toString()}`);
  if (r.error) throw new Error(`Query error: ${JSON.stringify(r.error)}`);
  return r.objectIds && r.objectIds.length > 0 ? r.objectIds[0] : null;
}

// ── Lot_ID formatter ────────────────────────────────────────────────────────
/**
 * normaliseLotId(lotCode)
 *
 * ArcGIS Customer Layer expects Lot_ID as a plain numeric string (e.g. "242").
 * The Node.js backend stores lotCode as "LOT-242" or "242".
 * This function strips the "LOT-" prefix if present.
 *
 * @param {string|null} lotCode
 * @returns {string|null}
 */
function normaliseLotId(lotCode) {
  if (!lotCode) return null;
  const s = String(lotCode).trim();
  // Strip "LOT-" prefix (case-insensitive)
  return s.replace(/^LOT-/i, '');
}

// ── Geographic enrichment from Footprint Polygon Layer ──────────────────────
/**
 * fetchGeoFields(arcgisBuildingId, token)
 *
 * Queries the Footprint Polygon Layer for the given building_id and returns
 * the geographic metadata fields that are missing from the MongoDB Building
 * document: lga_name, lga_code, state_code, country, ward_code, ward_name,
 * latitude (Y centroid), longitude (X centroid).
 *
 * Returns null if the polygon is not found or the query fails.
 *
 * @param {string} arcgisBuildingId
 * @param {string} token
 * @returns {Promise<Object|null>}
 */
async function fetchGeoFields(arcgisBuildingId, token) {
  try {
    const safeId = arcgisBuildingId.replace(/'/g, "''");
    const params = new URLSearchParams({
      where: `building_id = '${safeId}'`,
      outFields: 'lga_name,lga_code,state_code,country,ward_code,ward_name,SHAPE_Area',
      returnGeometry: 'true',
      geometryType: 'esriGeometryPolygon',
      outSR: '4326',
      resultRecordCount: '1',
      f: 'json',
      token,
    });
    const r = await httpsRequest(`${POLYGON_LAYER_URL}/query?${params.toString()}`);
    if (r.error || !r.features || r.features.length === 0) {
      console.warn(`[ArcGIS] fetchGeoFields: polygon not found for building_id="${arcgisBuildingId}"`);
      return null;
    }
    const feat = r.features[0];
    const attr = feat.attributes || {};

    // Compute centroid from polygon rings if geometry is available
    let lat = null;
    let lon = null;
    if (feat.geometry && feat.geometry.rings && feat.geometry.rings.length > 0) {
      const ring = feat.geometry.rings[0];
      if (ring.length > 0) {
        const sumX = ring.reduce((s, p) => s + p[0], 0);
        const sumY = ring.reduce((s, p) => s + p[1], 0);
        lon = parseFloat((sumX / ring.length).toFixed(7));
        lat = parseFloat((sumY / ring.length).toFixed(7));
      }
    }

    return {
      lga_name:   attr.lga_name   || null,
      lga_code:   attr.lga_code   || null,
      state_code: attr.state_code || null,
      country:    attr.country    || null,
      ward_code:  attr.ward_code  || null,
      ward_name:  attr.ward_name  || null,
      latitude:   lat,
      longitude:  lon,
    };
  } catch (err) {
    console.error(`[ArcGIS] fetchGeoFields failed for building_id="${arcgisBuildingId}": ${err.message}`);
    return null;
  }
}

// ── 1. Polygon status update ────────────────────────────────────────────────
/**
 * updatePolygon(building)
 *
 * Marks the Building Polygon as "Enumerated" after a unit is registered.
 * Writes only aggregate/status fields — never customer PII — to the polygon.
 *
 * @param {Object} building  Mongoose Building document (or plain object)
 * @param {string} enumeratorName  Full name of the enumerator
 */
export async function updatePolygon(building, enumeratorName) {
  if (!building.arcgisBuildingId) {
    console.log('[ArcGIS] updatePolygon: no arcgisBuildingId, skipping');
    return;
  }
  try {
    const token = await getToken();
    // Find the polygon OBJECTID by building_id attribute
    const safeId = building.arcgisBuildingId.replace(/'/g, "''");
    const objectId = await queryObjectId(
      POLYGON_LAYER_URL,
      `building_id = '${safeId}'`,
      token
    );
    if (!objectId) {
      console.warn(`[ArcGIS] updatePolygon: polygon not found for building_id="${building.arcgisBuildingId}"`);
      return;
    }
    const attributes = {
      OBJECTID: objectId,
      Validation: 'Enumerated',
      Validated_By: enumeratorName || 'Property Enumeration',
      V_Date: building.enumeratedAt ? new Date(building.enumeratedAt).getTime() : Date.now(),
      flat_no: building.unitCode || '',
      house_name: building.propertyType || '',
      Description: 'Validated',
    };
    const r = await post(`${POLYGON_LAYER_URL}/updateFeatures`, {
      features: JSON.stringify([{ attributes }]),
      f: 'json',
      token,
    });
    if (r.updateResults && r.updateResults[0] && r.updateResults[0].success) {
      console.log(`[ArcGIS] Polygon updated: building_id="${building.arcgisBuildingId}" OBJECTID=${objectId}`);
    } else {
      console.warn(`[ArcGIS] Polygon update result: ${JSON.stringify(r)}`);
    }
  } catch (err) {
    console.error(`[ArcGIS] Polygon update failed (non-blocking): ${err.message}`);
  }
}

// ── 2. Customer point upsert ────────────────────────────────────────────────
/**
 * upsertCustomerPoint(building, customerData, enumeratorName)
 *
 * Creates or updates one customer point per unit in Customer_Layer_gdb.
 * Composite key: building_id + flat_no (unit code).
 *
 * Now enriches each point with geographic fields (lga_name, lga_code,
 * state_code, country, ward_code, ward_name, Lat, Long) fetched from
 * the Footprint Polygon Layer.
 *
 * @param {Object} building       Mongoose Building document (or plain object)
 * @param {Object} [customerData] Optional linked customer details
 * @param {string} enumeratorName Full name of the enumerator (for Source field)
 */
export async function upsertCustomerPoint(building, customerData, enumeratorName) {
  if (!building.arcgisBuildingId) {
    console.log('[ArcGIS] upsertCustomerPoint: no arcgisBuildingId, skipping');
    return;
  }
  try {
    const token = await getToken();
    const safeId = building.arcgisBuildingId.replace(/'/g, "''");
    const unitCode = building.unitCode || 'R1';
    const safeUnit = unitCode.replace(/'/g, "''");
    const where = unitCode
      ? `building_id = '${safeId}' AND flat_no = '${safeUnit}'`
      : `building_id = '${safeId}'`;
    const existingObjectId = await queryObjectId(CUSTOMER_LAYER_URL, where, token);

    // ── Fetch geographic fields from Footprint Polygon Layer ──────────────
    const geo = await fetchGeoFields(building.arcgisBuildingId, token);

    // Resolve lat/lon: prefer polygon centroid, fall back to GPS from device
    const lat = (geo && geo.latitude  != null) ? geo.latitude  : (parseFloat(building.gpsLatitude)  || 0);
    const lon = (geo && geo.longitude != null) ? geo.longitude : (parseFloat(building.gpsLongitude) || 0);

    // Parse customer name
    let firstName = '';
    let lastName = '';
    if (customerData && customerData.name) {
      const parts = customerData.name.trim().split(/\s+/);
      firstName = parts[0] || '';
      lastName = parts.slice(1).join(' ') || '';
    }

    const attributes = {
      building_id: building.arcgisBuildingId,
      flat_no:     unitCode,
      // Fix: strip "LOT-" prefix so ArcGIS receives numeric Lot_ID (e.g. "242")
      Lot_ID:      normaliseLotId(building.lotCode),
      Lat:         lat,
      Long:        lon,
      first_name:  firstName,
      last_name:   lastName,
      cust_phone:  (customerData && customerData.phone) || building.contactPhoneNumber || '',
      customer_email: (customerData && customerData.email) || '',
      customer_type:  (customerData && customerData.propertyType) || building.propertyType || '',
      address:     (customerData && customerData.address) || building.address || '',
      Source:      enumeratorName || 'Property Enumeration',
      // Geographic fields from Footprint Polygon Layer
      lga_name:    (geo && geo.lga_name)   || null,
      lga_code:    (geo && geo.lga_code)   || null,
      state_code:  (geo && geo.state_code) || null,
      country:     (geo && geo.country)    || null,
      ward_code:   (geo && geo.ward_code)  || null,
      ward_name:   (geo && geo.ward_name)  || null,
    };

    let r;
    if (existingObjectId) {
      // Update existing point
      attributes.OBJECTID = existingObjectId;
      r = await post(`${CUSTOMER_LAYER_URL}/updateFeatures`, {
        features: JSON.stringify([{
          geometry: { x: lon, y: lat, spatialReference: { wkid: 4326 } },
          attributes,
        }]),
        f: 'json',
        token,
      });
      const ok = r.updateResults && r.updateResults[0] && r.updateResults[0].success;
      console.log(`[ArcGIS] Customer point ${ok ? 'updated' : 'update-failed'}: building_id="${building.arcgisBuildingId}" unit="${unitCode}" lga="${attributes.lga_name || 'n/a'}"`);
    } else {
      // Add new point
      r = await post(`${CUSTOMER_LAYER_URL}/addFeatures`, {
        features: JSON.stringify([{
          geometry: { x: lon, y: lat, spatialReference: { wkid: 4326 } },
          attributes,
        }]),
        f: 'json',
        token,
      });
      const ok = r.addResults && r.addResults[0] && r.addResults[0].success;
      console.log(`[ArcGIS] Customer point ${ok ? 'added' : 'add-failed'}: building_id="${building.arcgisBuildingId}" unit="${unitCode}" lga="${attributes.lga_name || 'n/a'}" objectId=${r.addResults && r.addResults[0] && r.addResults[0].objectId}`);
    }
    if (r && r.error) {
      console.warn(`[ArcGIS] Customer point upsert error: ${JSON.stringify(r.error)}`);
    }
  } catch (err) {
    console.error(`[ArcGIS] Customer point upsert failed (non-blocking): ${err.message}`);
  }
}

// ── 3. Combined write-back (convenience wrapper) ───────────────────────────
/**
 * writeBackBuilding(building, enumeratorName, customerData)
 *
 * Runs both polygon update and customer point upsert in parallel.
 * Fire-and-forget — never throws.
 *
 * @param {Object} building
 * @param {string} enumeratorName
 * @param {Object} [customerData]
 */
export function writeBackBuilding(building, enumeratorName, customerData) {
  // Fire-and-forget — do not await in the caller
  Promise.all([
    updatePolygon(building, enumeratorName),
    upsertCustomerPoint(building, customerData, enumeratorName),
  ]).catch((err) => {
    console.error('[ArcGIS] writeBackBuilding unexpected error:', err.message);
  });
}

// ── 4. Form Submission write-back (web survey / mobile app) ─────────────────
/**
 * writeBackFormSubmission(formSubmission, formValue, user)
 *
 * Called after a form submission is saved to MongoDB.
 * Upserts a customer point in the ArcGIS Customer Layer using the
 * building_id + flat_no composite key.
 *
 * Now enriches each point with geographic fields (lga_name, lga_code,
 * state_code, country, ward_code, ward_name, Lat, Long) fetched from
 * the Footprint Polygon Layer.
 *
 * Fire-and-forget — never throws, never blocks the HTTP response.
 *
 * @param {Object} formSubmission  Saved Mongoose FormSubmission document
 * @param {Object} formValue       Validated form input (from Joi)
 * @param {Object} user            req.user from auth middleware
 */
export async function writeBackFormSubmission(formSubmission, formValue, user) {
  const arcgisBuildingId = formSubmission.arcgisBuildingId || formValue.buildingId;
  if (!arcgisBuildingId) {
    console.log('[ArcGIS] writeBackFormSubmission: no arcgisBuildingId, skipping');
    return;
  }
  try {
    const token = await getToken();
    // Determine unit code: derive next available flat_no for this building
    const safeId = arcgisBuildingId.replace(/'/g, "''");
    const customerType = formValue.customerType || '1';

    // Query existing units for this building to determine next unit code
    const existingRes = await post(`${CUSTOMER_LAYER_URL}/query`, {
      where: `building_id = '${safeId}'`,
      outFields: 'flat_no',
      returnGeometry: 'false',
      f: 'json',
      token,
    });

    // Derive next unit code (R1, R2... for residential; C1, C2... for commercial)
    let nextUnitCode = 'R1';
    if (existingRes && existingRes.features && existingRes.features.length > 0) {
      const prefix = customerType === '2' ? 'C' : 'R';
      const existingNums = existingRes.features
        .map(f => f.attributes && f.attributes.flat_no)
        .filter(fn => fn && fn.startsWith(prefix))
        .map(fn => parseInt(fn.slice(1), 10))
        .filter(n => !isNaN(n));
      const maxNum = existingNums.length > 0 ? Math.max(...existingNums) : 0;
      nextUnitCode = `${prefix}${maxNum + 1}`;
    } else {
      nextUnitCode = customerType === '2' ? 'C1' : 'R1';
    }

    // Check if this exact unit already exists (idempotency)
    const existingObjectId = await queryObjectId(
      CUSTOMER_LAYER_URL,
      `building_id = '${safeId}' AND flat_no = '${nextUnitCode.replace(/'/g, "''")}'`,
      token
    );

    // ── Fetch geographic fields from Footprint Polygon Layer ──────────────
    const geo = await fetchGeoFields(arcgisBuildingId, token);

    // Resolve lat/lon: prefer polygon centroid, fall back to form value
    const lat = (geo && geo.latitude  != null) ? geo.latitude  : (parseFloat(formValue.latitude)  || 0);
    const lon = (geo && geo.longitude != null) ? geo.longitude : (parseFloat(formValue.longitude) || 0);

    // Parse customer name
    const fullName = formValue.customerName || '';
    const nameParts = fullName.trim().split(/\s+/);
    const firstName = nameParts[0] || '';
    const lastName = nameParts.slice(1).join(' ') || '';

    const attributes = {
      building_id:    arcgisBuildingId,
      flat_no:        nextUnitCode,
      // Fix: strip "LOT-" prefix so ArcGIS receives numeric Lot_ID
      Lot_ID:         normaliseLotId(formSubmission.lotCode || formValue.lotCode),
      business_name:  formValue.customerType === '2' ? fullName : null,
      first_name:     firstName,
      last_name:      lastName,
      cust_phone:     formValue.customerPhone || '',
      customer_email: formValue.customerEmail || '',
      customer_type:  customerType,
      address:        formValue.customerAddress || '',
      Lat:            lat,
      Long:           lon,
      status:         'active',
      // Geographic fields from Footprint Polygon Layer
      lga_name:    (geo && geo.lga_name)   || null,
      lga_code:    (geo && geo.lga_code)   || null,
      state_code:  (geo && geo.state_code) || null,
      country:     (geo && geo.country)    || null,
      ward_code:   (geo && geo.ward_code)  || null,
      ward_name:   (geo && geo.ward_name)  || null,
    };

    let r;
    if (existingObjectId) {
      attributes.OBJECTID = existingObjectId;
      r = await post(`${CUSTOMER_LAYER_URL}/updateFeatures`, {
        features: JSON.stringify([{
          geometry: { x: lon, y: lat, spatialReference: { wkid: 4326 } },
          attributes,
        }]),
        f: 'json',
        token,
      });
      const ok = r.updateResults && r.updateResults[0] && r.updateResults[0].success;
      console.log(`[ArcGIS] Form submission customer point ${ok ? 'updated' : 'update-failed'}: building_id="${arcgisBuildingId}" unit="${nextUnitCode}" lga="${attributes.lga_name || 'n/a'}"`);
    } else {
      r = await post(`${CUSTOMER_LAYER_URL}/addFeatures`, {
        features: JSON.stringify([{
          geometry: { x: lon, y: lat, spatialReference: { wkid: 4326 } },
          attributes,
        }]),
        f: 'json',
        token,
      });
      const ok = r.addResults && r.addResults[0] && r.addResults[0].success;
      console.log(`[ArcGIS] Form submission customer point ${ok ? 'added' : 'add-failed'}: building_id="${arcgisBuildingId}" unit="${nextUnitCode}" lga="${attributes.lga_name || 'n/a'}" objectId=${r.addResults && r.addResults[0] && r.addResults[0].objectId}`);
    }
    if (r && r.error) {
      console.warn(`[ArcGIS] Form submission customer point error: ${JSON.stringify(r.error)}`);
    }
  } catch (err) {
    console.error(`[ArcGIS] writeBackFormSubmission failed (non-blocking): ${err.message}`);
  }
}

// ── 5. Geographic backfill helper (used by backfill script and admin endpoint) ──
/**
 * enrichCustomerPoint(objectId, arcgisBuildingId, token)
 *
 * Fetches geographic fields for the given arcgisBuildingId from the Footprint
 * Polygon Layer and updates the Customer Layer point identified by objectId.
 *
 * Used by:
 *  - The one-time backfill script (arcgisBackfill.js)
 *  - The admin tRPC endpoint (propertyEnumeration.triggerBackfill)
 *
 * @param {number} objectId
 * @param {string} arcgisBuildingId
 * @param {string} token
 * @returns {Promise<boolean>} true if update succeeded
 */
export async function enrichCustomerPoint(objectId, arcgisBuildingId, token) {
  const geo = await fetchGeoFields(arcgisBuildingId, token);
  if (!geo) return false;

  const attributes = {
    OBJECTID:   objectId,
    lga_name:   geo.lga_name   || null,
    lga_code:   geo.lga_code   || null,
    state_code: geo.state_code || null,
    country:    geo.country    || null,
    ward_code:  geo.ward_code  || null,
    ward_name:  geo.ward_name  || null,
  };

  // Only update geometry (Lat/Long) if polygon centroid is available
  const features = (geo.latitude != null && geo.longitude != null)
    ? [{ geometry: { x: geo.longitude, y: geo.latitude, spatialReference: { wkid: 4326 } }, attributes }]
    : [{ attributes }];

  const r = await post(`${CUSTOMER_LAYER_URL}/updateFeatures`, {
    features: JSON.stringify(features),
    f: 'json',
    token,
  });
  const ok = r.updateResults && r.updateResults[0] && r.updateResults[0].success;
  if (!ok) {
    console.warn(`[ArcGIS] enrichCustomerPoint failed for OBJECTID=${objectId}: ${JSON.stringify(r)}`);
  }
  return ok;
}

/**
 * fetchGeoFieldsForBuilding(arcgisBuildingId)
 *
 * Public wrapper around fetchGeoFields — acquires a token automatically.
 * Used by propertyEnumeration.js to populate geographic fields on the Building
 * MongoDB document after registration (B2 fix).
 *
 * @param {string} arcgisBuildingId
 * @returns {Promise<Object|null>}
 */
export async function fetchGeoFieldsForBuilding(arcgisBuildingId) {
  try {
    const token = await getToken();
    return await fetchGeoFields(arcgisBuildingId, token);
  } catch (err) {
    console.error('[ArcGIS] fetchGeoFieldsForBuilding failed:', err.message);
    return null;
  }
}

/**
 * getToken (exported for use by backfill script)
 */
export { getToken };
