import express from "express";
import Building from "../../Models/Building.js";
import Customer from "../../Models/Customer.js";
import EnumerationSession from "../../Models/EnumerationSession.js";
import { authenticatePropertyEnumeration as propertyEnumerationAuth } from "../../Middlewares/propertyEnumerationAuth.js";
import { Parser } from 'json2csv';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { uploadToS3 as s3Upload } from "../../helpers/s3Upload.js";
import multer from "multer";
import csv from "csv-parser";
import XLSX from "xlsx";
import fs from "fs";
import { writeBackBuilding, getToken } from '../../services/arcgisWriteBack.js';

const router = express.Router();

// Configure multer for file uploads
const upload = multer({
  dest: "/tmp/uploads/",
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit
  }
});

// ============================================================================
// BUILDING APIS
// ============================================================================

/**
 * POST /property-enumeration/buildings
 * Create a new building enumeration
 */
router.post("/buildings", propertyEnumerationAuth(), upload.fields([{ name: "photo", maxCount: 4 }]), async (req, res) => {
  try {
    const {
      address,
      buildingName,
      landmarkDescription,
      lotCode,
      propertyType,
      numberOfUnits,
      gpsAccuracy,
      contactPersonName,
      contactPhoneNumber,
      notes,
      unitCode,
      arcgisBuildingId
    } = req.body;

    // FIX: Accept latitude/longitude as aliases for gpsLatitude/gpsLongitude (mobile app compatibility)
    const gpsLatitude = req.body.gpsLatitude || req.body.latitude;
    const gpsLongitude = req.body.gpsLongitude || req.body.longitude;

    // Validate required fields
    const missingFields = [];
    if (!address) missingFields.push('address');
    if (!lotCode) missingFields.push('lotCode');
    if (!propertyType) missingFields.push('propertyType');
    if (!numberOfUnits) missingFields.push('numberOfUnits');
    if (!gpsLatitude) missingFields.push('gpsLatitude (or latitude)');
    if (!gpsLongitude) missingFields.push('gpsLongitude (or longitude)');
    if (missingFields.length > 0) {
      return res.status(400).json({
        success: false,
        error: `Missing required fields: ${missingFields.join(', ')}`,
        details: {
          required: ["address", "lotCode", "propertyType", "numberOfUnits", "gpsLatitude", "gpsLongitude"],
          missing: missingFields,
          received: Object.keys(req.body)
        }
      });
    }

    // Validate property type
    const validPropertyTypes = ["Residential", "Commercial", "Industrial", "Mixed-Use"];
    if (!validPropertyTypes.includes(propertyType)) {
      return res.status(400).json({
        success: false,
        error: "Invalid property type",
        details: {
          validTypes: validPropertyTypes,
          received: propertyType
        }
      });
    }

    // Generate building ID
    const buildingId = await Building.generateBuildingId(req.user.companyId, lotCode);

    // Handle photo uploads
    let photoUrls = [];
    if (req.files && (req.files.photo || req.files.photos)) {
      const photos = req.files.photo || req.files.photos || [];
      
      if (photos.length > 4) {
        return res.status(400).json({
          success: false,
          error: "Maximum 4 photos allowed per building"
        });
      }

      for (const photo of photos) {
        try {
          const photoUrl = await s3Upload(photo, `buildings/${buildingId}`);
          photoUrls.push(photoUrl);
        } catch (uploadError) {
          console.error("Photo upload error:", uploadError);
        }
      }
    }

    // Create building
    const building = new Building({
      buildingId,
      address,
      buildingName,
      landmarkDescription,
      lotCode,
      companyId: req.companyId,
      propertyType,
      numberOfUnits,
      gpsLatitude,
      gpsLongitude,
      gpsAccuracy,
      contactPersonName,
      contactPhoneNumber,
      photoUrls,
      enumeratorId: req.user._id,
      enumeratedAt: new Date(),
      notes,
      unitCode: unitCode || null,
      arcgisBuildingId: arcgisBuildingId || null
    });

    await building.save();

    // E1: Validation — warn if arcgisBuildingId is missing (building not matched to polygon)
    if (!building.arcgisBuildingId) {
      console.warn('[PropertyEnum] E1 WARNING: Building saved without arcgisBuildingId. ' +
        'This building will NOT appear in ArcGIS Customer Layer or geographic reports. ' +
        'Building MongoDB ID:', building._id.toString());
      // Return a warning flag in the response (non-blocking — registration still succeeds)
    }

    // Fire-and-forget ArcGIS write-back + geographic field population (A1 + B2 fix)
    if (building.arcgisBuildingId) {
      const enumeratorName = req.user && req.user.name ? req.user.name : 'Property Enumeration';
      // Populate geographic fields from Footprint Polygon Layer asynchronously
      (async () => {
        try {
          const { fetchGeoFieldsForBuilding } = await import('../../services/arcgisWriteBack.js');
          const geo = await fetchGeoFieldsForBuilding(building.arcgisBuildingId);
          if (geo) {
            await Building.findByIdAndUpdate(building._id, {
              lgaName:   geo.lga_name   || null,
              lgaCode:   geo.lga_code   || null,
              stateCode: geo.state_code || null,
              country:   geo.country    || null,
              wardCode:  geo.ward_code  || null,
              wardName:  geo.ward_name  || null,
            });
          }
        } catch (geoErr) {
          console.error('[Building] geo field population failed (non-blocking):', geoErr.message);
        }
      })();
      writeBackBuilding(building, enumeratorName, null);
    }

    // Update active enumeration session
    await EnumerationSession.updateOne(
      {
        userId: req.user._id,
        companyId: req.companyId,
        endTime: null
      },
      {
        $inc: { buildingsEnumerated: 1 },
        $set: { lastActivityAt: new Date() }
      }
    );

    res.status(201).json({
      success: true,
      data: {
        building: {
          buildingId: building.buildingId,
          address: building.address,
          buildingName: building.buildingName,
          lotCode: building.lotCode,
          propertyType: building.propertyType,
          numberOfUnits: building.numberOfUnits,
          gpsLatitude: building.gpsLatitude,
          gpsLongitude: building.gpsLongitude,
          photoUrls: building.photoUrls,
          enumeratedAt: building.enumeratedAt,
          createdAt: building.createdAt,
          unitCode: building.unitCode || null,
          arcgisBuildingId: building.arcgisBuildingId || null,
          linkedCustomerId: building.linkedCustomerId || null,
          linkedCustomerName: building.linkedCustomerName || null
        }
      },
      message: "Building enumerated successfully"
    });
  } catch (error) {
    console.error("Create building error:", error);
    
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        error: "Building ID already exists",
        details: {
          buildingId: error.keyValue.buildingId
        }
      });
    }

    res.status(500).json({
      success: false,
      error: "Failed to create building",
      details: error.message
    });
  }
});

/**
 * GET /property-enumeration/buildings
 * List buildings with pagination and filtering
 */
router.get("/buildings", propertyEnumerationAuth(), async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      lotCode,
      propertyType,
      search,
      sessionId,
      arcgisBuildingId
    } = req.query;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    // Build query
    // FIX: Admin users have companyId=null; allow them to see all buildings.
    const query = { isActive: true };
    if (req.companyId) query.companyId = req.companyId;

    if (lotCode) {
      query.lotCode = lotCode;
    }

    if (propertyType) {
      query.propertyType = propertyType;
    }

    if (arcgisBuildingId) {
      query.arcgisBuildingId = arcgisBuildingId;
    }

    if (search) {
      query.$or = [
        { buildingId: { $regex: search, $options: 'i' } },
        { address: { $regex: search, $options: 'i' } },
        { buildingName: { $regex: search, $options: 'i' } },
        { arcgisBuildingId: { $regex: search, $options: 'i' } }
      ];
    }

    // Filter by sessionId
    if (sessionId) {
      try {
        const sess = await EnumerationSession.findOne({ $or: [{ sessionId }, { _id: sessionId }], companyId: req.companyId }).lean();
        if (sess) {
          query.enumeratorId = sess.userId;
          if (!query.lotCode) query.lotCode = sess.lotCode;
          query.enumeratedAt = { $gte: sess.startTime };
          if (sess.endTime) query.enumeratedAt.$lte = sess.endTime;
        }
      } catch (e) { /* ignore invalid sessionId */ }
    }
    // Execute query
    const [buildings, total] = await Promise.all([
      Building.find(query)
        .populate('enumeratorId', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Building.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: {
        buildings,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          pages: Math.ceil(total / limitNum)
        }
      }
    });
  } catch (error) {
    console.error("List buildings error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to list buildings",
      details: error.message
    });
  }
});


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

/**
 * GET /property-enumeration/buildings/:buildingId
 * Get building details by ID
 */
router.get("/buildings/:buildingId", propertyEnumerationAuth(), async (req, res) => {
  try {
    const { buildingId } = req.params;

    const building = await Building.findOne({
      $or: [
        { buildingId, companyId: req.companyId, isActive: true },
        { arcgisBuildingId: buildingId, companyId: req.companyId, isActive: true }
      ]
    })
      .populate('enumeratorId', 'name email')
      .populate('lastUpdatedBy', 'name email')
      .lean();
    if (!building) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        details: { buildingId }
      });
    }
    // Get linked customers
    const linkedCustomers = await Customer.find({
      buildingId: building.buildingId,
      companyId: req.companyId,
      isActive: true
    })
      .select('customerId customerName address phoneNumber isDigitalized linkedAt')
      .lean();

    res.json({
      success: true,
      data: {
        building,
        linkedCustomers
      }
    });
  } catch (error) {
    console.error("Get building error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to get building",
      details: error.message
    });
  }
});

/**
 * PATCH /property-enumeration/buildings/:buildingId
 * Update building details (alias for PUT - supports partial updates)
 */
router.patch("/buildings/:buildingId", propertyEnumerationAuth(), async (req, res) => {
  try {
    const { buildingId } = req.params;
    // Support lookup by MongoDB _id (frontend v1.36.0+) OR by buildingId code (legacy)
    let building;
    const mongoose = await import('mongoose');
    if (mongoose.default.Types.ObjectId.isValid(buildingId)) {
      building = await Building.findOne({ _id: buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      building = await Building.findOne({ buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      building = await Building.findOne({ arcgisBuildingId: buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      return res.status(404).json({ success: false, message: "Building not found" });
    }
    // Verify ownership
    if (String(building.companyId) !== String(req.user.companyId)) {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }
    // Protected fields — never allow editing these
    const PROTECTED = ['lotCode', 'gpsLatitude', 'gpsLongitude', 'unitCode', 'arcgisBuildingId', 'buildingId', 'userId', 'enumeratorId', 'companyId', 'createdAt'];
    const { address, buildingName, landmarkDescription, propertyType, numberOfUnits, contactPersonName, contactPhoneNumber, notes } = req.body;
    const updateFields = {};
    if (address !== undefined) updateFields.address = address;
    if (buildingName !== undefined) updateFields.buildingName = buildingName;
    if (landmarkDescription !== undefined) updateFields.landmarkDescription = landmarkDescription;
    if (propertyType !== undefined) updateFields.propertyType = propertyType; // store as received (frontend sends lowercase)
    if (numberOfUnits !== undefined) updateFields.numberOfUnits = numberOfUnits;
    if (contactPersonName !== undefined) updateFields.contactPersonName = contactPersonName;
    if (contactPhoneNumber !== undefined) updateFields.contactPhoneNumber = contactPhoneNumber;
    if (notes !== undefined) updateFields.notes = notes;
    updateFields.lastUpdatedBy = req.user._id;
    updateFields.lastUpdatedAt = new Date();
    Object.assign(building, updateFields);
    await building.save();
    const updated = await Building.findById(building._id).lean();
    res.json({
      success: true,
      data: {
        building: {
          _id: updated._id,
          buildingId: updated.buildingId,
          address: updated.address,
          buildingName: updated.buildingName || null,
          lotCode: updated.lotCode,
          propertyType: updated.propertyType,
          numberOfUnits: updated.numberOfUnits,
          gpsLatitude: updated.gpsLatitude,
          gpsLongitude: updated.gpsLongitude,
          photoUrls: updated.photoUrls || [],
          unitCode: updated.unitCode || null,
          arcgisBuildingId: updated.arcgisBuildingId || null,
          linkedCustomerId: updated.linkedCustomerId || null,
          linkedCustomerName: updated.linkedCustomerName || null,
          enumeratedAt: updated.enumeratedAt,
          createdAt: updated.createdAt,
          updatedAt: updated.lastUpdatedAt || updated.updatedAt || new Date()
        }
      },
      message: "Building updated successfully"
    });
  } catch (error) {
    console.error("Update building error:", error);
    res.status(500).json({ success: false, error: "Failed to update building", details: error.message });
  }
});
/**
 * PUT /property-enumeration/buildings/:buildingId
 * Update building details
 */

router.put("/buildings/:buildingId", propertyEnumerationAuth(), async (req, res) => {
  try {
    const { buildingId } = req.params;
    const {
      address,
      buildingName,
      landmarkDescription,
      propertyType,
      numberOfUnits,
      gpsLatitude,
      gpsLongitude,
      gpsAccuracy,
      contactPersonName,
      contactPhoneNumber,
      notes
    } = req.body;

    // Find building - support MongoDB _id (frontend v1.36.0+) OR buildingId code (legacy)
    let building;
    const mongoose3 = await import('mongoose');
    if (mongoose3.default.Types.ObjectId.isValid(buildingId)) {
      building = await Building.findOne({ _id: buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      building = await Building.findOne({ buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      building = await Building.findOne({ arcgisBuildingId: buildingId, companyId: req.companyId, isActive: true });
    }

    if (!building) {
      return res.status(404).json({
        success: false,
        message: "Building not found"
      });
    }

    // Validate property type if provided
    if (propertyType) {
      const validPropertyTypes = ["Residential", "Commercial", "Industrial", "Mixed-Use"];
      if (!validPropertyTypes.includes(propertyType)) {
        return res.status(400).json({
          success: false,
          error: "Invalid property type",
          details: {
            validTypes: validPropertyTypes,
            received: propertyType
          }
        });
      }
    }

    // Update fields
    const updateFields = {};
    if (address) updateFields.address = address;
    if (buildingName !== undefined) updateFields.buildingName = buildingName;
    if (landmarkDescription !== undefined) updateFields.landmarkDescription = landmarkDescription;
    if (propertyType) updateFields.propertyType = propertyType;
    if (numberOfUnits) updateFields.numberOfUnits = numberOfUnits;
    if (gpsLatitude) updateFields.gpsLatitude = gpsLatitude;
    if (gpsLongitude) updateFields.gpsLongitude = gpsLongitude;
    if (gpsAccuracy) updateFields.gpsAccuracy = gpsAccuracy;
    if (contactPersonName !== undefined) updateFields.contactPersonName = contactPersonName;
    if (contactPhoneNumber !== undefined) updateFields.contactPhoneNumber = contactPhoneNumber;
    if (notes !== undefined) updateFields.notes = notes;

    updateFields.lastUpdatedBy = req.user._id;
    updateFields.lastUpdatedAt = new Date();

    // Update building
    Object.assign(building, updateFields);
    await building.save();

    res.json({
      success: true,
      data: {
        building: await building.populate('enumeratorId lastUpdatedBy', 'name email')
      },
      message: "Building updated successfully"
    });
  } catch (error) {
    console.error("Update building error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to update building",
      details: error.message
    });
  }
});

/**
 * DELETE /property-enumeration/buildings/:buildingId
 * Soft delete a building
 */
router.delete("/buildings/:buildingId", propertyEnumerationAuth(), async (req, res) => {
  try {
    const { buildingId } = req.params;

    // Find building - support MongoDB _id (frontend v1.36.0+) OR buildingId code (legacy)
    let building;
    const mongoose3 = await import('mongoose');
    if (mongoose3.default.Types.ObjectId.isValid(buildingId)) {
      building = await Building.findOne({ _id: buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      building = await Building.findOne({ buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      building = await Building.findOne({ arcgisBuildingId: buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      return res.status(404).json({ success: false, message: "Building not found" });
    }

    // Check if building has linked customers
    const linkedCustomersCount = await Customer.countDocuments({
      buildingId: building.buildingId,
      companyId: req.companyId,
      isActive: true
    });

    if (linkedCustomersCount > 0) {
      return res.status(400).json({
        success: false,
        error: "Cannot delete building with linked customers",
        details: {
          buildingId,
          linkedCustomersCount
        }
      });
    }

    // Soft delete
    building.isActive = false;
    building.lastUpdatedBy = req.user._id;
    building.lastUpdatedAt = new Date();
    await building.save();

    res.json({
      success: true,
      message: "Building deleted successfully",
      data: {
        buildingId: building.buildingId
      }
    });
  } catch (error) {
    console.error("Delete building error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to delete building",
      details: error.message
    });
  }
});

/**
 * POST /property-enumeration/buildings/:buildingId/photos
 * Upload additional photos to a building
 */
router.post("/buildings/:buildingId/photos", propertyEnumerationAuth(), upload.array("photos", 4), async (req, res) => {
  try {
    const { buildingId } = req.params;
    // Find building - support MongoDB _id (v1.36.0+) OR buildingId code (legacy)
    let building;
    const mongoose_ph = await import("mongoose");
    if (mongoose_ph.default.Types.ObjectId.isValid(buildingId)) {
      building = await Building.findOne({ _id: buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      building = await Building.findOne({ buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      building = await Building.findOne({ arcgisBuildingId: buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      return res.status(404).json({ success: false, message: "Building not found" });
    }
    const currentPhotoCount = building.photoUrls ? building.photoUrls.length : 0;
    if (currentPhotoCount >= 4) {
      return res.status(400).json({
        success: false,
        error: "Maximum 4 photos allowed per building",
        details: {
          currentCount: currentPhotoCount,
          maxAllowed: 4
        }
      });
    }

    // Handle photo uploads (multer populates req.files as array via upload.array())
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, error: "No photos provided" });
    }

    const photos = req.files;
    const remainingSlots = 4 - currentPhotoCount;

    if (photos.length > remainingSlots) {
      return res.status(400).json({
        success: false,
        error: `Can only upload ${remainingSlots} more photo(s)`,
        details: {
          currentCount: currentPhotoCount,
          maxAllowed: 4,
          remainingSlots
        }
      });
    }

    // Upload photos
    const newPhotoUrls = [];
    for (const photo of photos) {
      try {
        const photoUrl = await s3Upload(photo, `buildings/${buildingId}`);
        newPhotoUrls.push(photoUrl);
      } catch (uploadError) {
        console.error("Photo upload error:", uploadError);
        return res.status(500).json({
          success: false,
          error: "Failed to upload photo",
          details: uploadError.message
        });
      }
    }

    // Update building
    building.photoUrls = [...(building.photoUrls || []), ...newPhotoUrls];
    building.lastUpdatedBy = req.user._id;
    building.lastUpdatedAt = new Date();
    await building.save();

    res.json({
      success: true,
      data: {
        photoUrls: building.photoUrls,
        totalPhotos: building.photoUrls.length
      },
      message: "Photos uploaded successfully"
    });
  } catch (error) {
    console.error("Upload photos error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to upload photos",
      details: error.message
    });
  }
});

/**
 * DELETE /property-enumeration/buildings/:buildingId/photos/:photoRef
 * Remove a specific photo from a building. :photoRef is URL-encoded photo URL.
 */
router.delete("/buildings/:buildingId/photos/:photoRef", propertyEnumerationAuth(), async (req, res) => {
  try {
    const { buildingId } = req.params;
    const photoUrl = decodeURIComponent(req.params.photoRef);
    // Support lookup by MongoDB _id (frontend v1.36.0+) OR by buildingId code (legacy)
    let building;
    const mongoose4 = await import('mongoose');
    if (mongoose4.default.Types.ObjectId.isValid(buildingId)) {
      building = await Building.findOne({ _id: buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      building = await Building.findOne({ buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) {
      building = await Building.findOne({ arcgisBuildingId: buildingId, companyId: req.companyId, isActive: true });
    }
    if (!building) return res.status(404).json({ success: false, message: "Building not found" });
    const idx = (building.photoUrls || []).indexOf(photoUrl);
    if (idx === -1) return res.status(404).json({ success: false, message: "Photo not found" });
    building.photoUrls.splice(idx, 1);
    building.lastUpdatedBy = req.user._id;
    building.lastUpdatedAt = new Date();
    await building.save();
    try {
      const { deleteFromS3 } = await import("../../helpers/s3Upload.js");
      await deleteFromS3(photoUrl);
    } catch (s3Err) { console.warn("[PhotoDelete] S3 delete failed:", s3Err.message); }
    res.json({
      success: true,
      data: {
        photoUrls: building.photoUrls,
        totalPhotos: building.photoUrls.length
      },
      message: "Photo deleted successfully"
    });
  } catch (error) {
    console.error("Delete photo error:", error);
    res.status(500).json({ success: false, error: "Failed to delete photo", details: error.message });
  }
});

// ============================================================================
// CUSTOMER APIS
// ============================================================================

/**
 * GET /property-enumeration/customers/template
 * Download a blank CSV template for bulk customer import
 * Returns a CSV file with the correct column headers and one example row
 */
router.get("/customers/template", propertyEnumerationAuth(), (req, res) => {
  const headers = ['customerName', 'address', 'lotCode', 'phone', 'email', 'customerType', 'customerId'];
  const exampleRow = [
    'John Doe',
    '12 Example Street, Lagos',
    '6',
    '08012345678',
    'johndoe@example.com',
    'Residential',
    '' // leave blank — system auto-generates if omitted
  ];

  // Build CSV content
  const csvLines = [
    headers.join(','),
    exampleRow.map(v => `"${v}"`).join(',')
  ];
  const csvContent = csvLines.join('\n');

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename=customer-import-template.csv');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(csvContent);
});

/**
 * POST /property-enumeration/customers/import
 * Bulk import customers from CSV or Excel file
 */
router.post("/customers/import", propertyEnumerationAuth(), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "No file provided"
      });
    }

    const { lotCode, ownerCompanyId: bodyCompanyId } = req.body;
    // Admin users may not have a company attached; allow them to specify ownerCompanyId in body
    if (bodyCompanyId && (req.user.role === 'admin' || req.user.role === 'superadmin')) {
      const { default: Company } = await import('../../Models/company.js');
      const overrideCompany = await Company.findOne({ companyId: bodyCompanyId }).lean();
      if (overrideCompany) {
        req.company = overrideCompany;
        req.companyId = overrideCompany.companyId;
      }
    }
    if (!lotCode) {
      // Clean up uploaded file
      fs.unlinkSync(req.file.path);
      return res.status(400).json({
        success: false,
        error: "Lot code is required for customer import"
      });
    }

    // Parse file based on extension
    let customers = [];
    const fileExt = req.file.originalname.split('.').pop().toLowerCase();

    if (fileExt === 'csv') {
      customers = await parseCSV(req.file.path);
    } else if (fileExt === 'xlsx' || fileExt === 'xls') {
      customers = await parseExcel(req.file.path);
    } else {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({
        success: false,
        error: "Invalid file format. Only CSV and Excel files are supported."
      });
    }

    // Validate and process customers
    const results = {
      total: customers.length,
      imported: 0,
      skipped: 0,
      errors: []
    };

    for (let i = 0; i < customers.length; i++) {
      const customerData = customers[i];
      
      try {
        if (!customerData.customerName || !customerData.address) {
          results.skipped++;
          results.errors.push({
            row: i + 2,
            error: "Missing required fields (customerName, address)"
          });
          continue;
        }

        // Generate customer ID: use {BUILDING_ID} R1/R2/C1/C2 format if buildingId present, else legacy
        const csvBatchId = `CSV-${Date.now()}`;
        const resolvedCompanyId = req.companyId || (req.body && req.body.ownerCompanyId) || null;
        const rawType = customerData.customerType || customerData.propertyType || 'Residential';
        const normType = rawType.charAt(0).toUpperCase() + rawType.slice(1).toLowerCase();
        const csvBuildingId = customerData.buildingId || null;
        let customerId;
        if (csvBuildingId) {
          const tPrefix = normType === 'Commercial' ? 'C' : normType === 'Industrial' ? 'I' : 'R';
          const cnt = await Customer.countDocuments({ buildingId: csvBuildingId, customerType: normType, isActive: true });
          customerId = `${csvBuildingId} ${tPrefix}${cnt + 1}`;
        } else {
          customerId = `CUST-${resolvedCompanyId || 'IMPORT'}-${lotCode}-${Date.now()}-${Math.random().toString(36).substr(2,6).toUpperCase()}`;
        }
        const customer = new Customer({
          customerId,
          customerName: customerData.customerName,
          address: customerData.address,
          phoneNumber: customerData.phoneNumber || null,
          email: customerData.email || null,
          lotCode,
          buildingId: csvBuildingId || undefined,
          companyId: resolvedCompanyId,
          customerType: normType,
          isDigitalized: true,
          digitalizedAt: new Date(),
          digitalizedBy: req.user._id || null,
          importedBy:    req.user._id || req.user.id || 'csv-import',
          importBatchId: csvBatchId,
          importedFrom:  req.file ? req.file.originalname : 'csv',
          importedAt:    new Date()
        });

        // Use findByIdAndUpdate to avoid re-validating pre-existing legacy fields
    // (importBatchId, importedBy, customerType case) that predate schema enforcement.
    const updatedCustomer = await Customer.findByIdAndUpdate(
      customer._id,
      {
        $set: {
          buildingId: buildingId,
          linkedAt: new Date(),
          linkedBy: req.user._id
        }
      },
      { new: true, runValidators: false }
    ).populate("linkedBy", "name email");
        results.imported++;
      } catch (error) {
        results.skipped++;
        results.errors.push({
          row: i + 2,
          customerName: customerData.customerName,
          error: error.message
        });
      }
    }

    fs.unlinkSync(req.file.path);

    res.json({
      success: true,
      data: results,
      message: `Import complete: ${results.imported} customers imported, ${results.skipped} skipped`
    });
  } catch (error) {
    console.error("Import customers error:", error);
    
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }

    res.status(500).json({
      success: false,
      error: "Failed to import customers",
      details: error.message
    });
  }
});

/**
 * POST /property-enumeration/customers
 * Create a single customer record
 * Any authenticated user can create customers for their company
 *
 * Request body:
 * {
 *   customerName: string (required)
 *   address: string (required)
 *   lotCode: string (required)
 *   phoneNumber?: string
 *   email?: string
 *   customerType?: 'Residential' | 'Commercial' | 'Industrial'
 *   notes?: string
 * }
 */
router.post("/customers", propertyEnumerationAuth(), async (req, res) => {
  try {
    const { customerName, address, lotCode, phoneNumber, email, customerType, notes } = req.body;

    // Validate required fields
    if (!customerName || !address || !lotCode) {
      return res.status(400).json({
        success: false,
        error: "customerName, address, and lotCode are required"
      });
    }

    // Validate customerType if provided
    const validTypes = ['Residential', 'Commercial', 'Industrial'];
    const normalizedType = customerType
      ? (customerType.charAt(0).toUpperCase() + customerType.slice(1).toLowerCase())
      : 'Residential';
    if (customerType && !validTypes.includes(normalizedType)) {
      return res.status(400).json({
        success: false,
        error: `Invalid customerType. Must be one of: ${validTypes.join(', ')}`
      });
    }

    // Resolve companyId — admin users use their ownerCompanyId or the request body
    const companyId = req.companyId || req.body.companyId;
    if (!companyId) {
      return res.status(400).json({
        success: false,
        error: "Cannot determine company. Please provide companyId in request body."
      });
    }

    // Normalize lotCode (strip LOT- prefix if present)
    const normalizedLot = String(lotCode).replace(/^LOT-/i, '').toUpperCase();

    // Generate customer ID in format: {BUILDING_ID} R1/R2/C1/C2/I1/I2
    // If buildingId is provided, use the new standard format; otherwise fall back to legacy
    const buildingIdForCust = req.body.buildingId || null;
    let customerId;
    if (buildingIdForCust) {
      const typePrefix = normalizedType === 'Commercial' ? 'C' : normalizedType === 'Industrial' ? 'I' : 'R';
      // Count existing customers of same type for this building to determine next sequence number
      const existingCount = await Customer.countDocuments({
        buildingId: buildingIdForCust,
        customerType: normalizedType,
        isActive: true
      });
      customerId = `${buildingIdForCust} ${typePrefix}${existingCount + 1}`;
    } else {
      // Legacy fallback when no buildingId is provided
      customerId = `CUST-${companyId}-${normalizedLot}-${Date.now()}-${Math.random().toString(36).substr(2, 6).toUpperCase()}`;
    }
    const importBatchId = `SINGLE-${Date.now()}`;

    const customer = await Customer.create({
      customerId,
      customerName: customerName.trim(),
      address: address.trim(),
      lotCode: normalizedLot,
      buildingId: buildingIdForCust || undefined,
      companyId,
      phoneNumber: phoneNumber || null,
      email: email ? email.toLowerCase().trim() : null,
      customerType: normalizedType,
      notes: notes || null,
      isDigitalized: false,
      importedBy: req.user._id,
      importBatchId,
      importedFrom: 'single-create',
      importedAt: new Date(),
      isActive: true,
    });

    res.status(201).json({
      success: true,
      data: customer,
      message: "Customer created successfully"
    });
  } catch (error) {
    console.error("Create customer error:", error);
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        error: "A customer with this ID already exists"
      });
    }
    res.status(500).json({
      success: false,
      error: "Failed to create customer",
      details: error.message
    });
  }
});

/**
 * GET /property-enumeration/customers
 * List customers with pagination and filtering
 */
router.get("/customers", propertyEnumerationAuth(), async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      lotCode,
      isDigitalized,
      buildingId,
      search
    } = req.query;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    // FIX: Admin users have companyId=null; allow them to see all customers.
    // They can optionally filter by ownerCompanyId query param.
    const query = { isActive: true };
    if (req.companyId) {
      query.companyId = req.companyId;
    } else if (req.query.ownerCompanyId) {
      query.companyId = req.query.ownerCompanyId;
    }

    if (lotCode) {
      // Accept both LOT-6 and 6 formats
      const normLotCode = String(lotCode).replace(/^LOT-/i, '');
      query.lotCode = normLotCode;
    }
    if (isDigitalized !== undefined) query.isDigitalized = isDigitalized === 'true';
    if (buildingId) {
      // Accept either buildingId or arcgisBuildingId as filter — match against both stored fields
      query.$or = [
        { buildingId: buildingId },
        { linkedBuildingId: buildingId }
      ];
    }
    if (search) {
      query.$or = [
        { customerId: { $regex: search, $options: 'i' } },
        { customerName: { $regex: search, $options: 'i' } },
        { address: { $regex: search, $options: 'i' } },
        { phoneNumber: { $regex: search, $options: 'i' } }
      ];
    }

    const [customers, total] = await Promise.all([
      Customer.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Customer.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: {
        customers,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          pages: Math.ceil(total / limitNum)
        }
      }
    });
  } catch (error) {
    console.error("List customers error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to list customers",
      details: error.message
    });
  }
});

/**
 * GET /property-enumeration/customers/search
 * Search customers with autocomplete
 * FIX: Registered BEFORE /:customerId to prevent Express route shadowing.
 */
router.get("/customers/search", propertyEnumerationAuth(), async (req, res) => {
  try {
    const { q, lotCode, limit = 10 } = req.query;
    if (!q || q.length < 2) {
      return res.status(400).json({
        success: false,
        error: "Search query must be at least 2 characters"
      });
    }
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    // FIX: Admin users (companyId=null) can search across all companies
    const query = { isActive: true };
    if (req.companyId) query.companyId = req.companyId;
    query.$or = [
      { customerId: { $regex: q, $options: 'i' } },
      { customerName: { $regex: q, $options: 'i' } },
      { address: { $regex: q, $options: 'i' } },
      { phoneNumber: { $regex: q, $options: 'i' } }
    ];
    if (lotCode) query.lotCode = lotCode;
    const customers = await Customer.find(query)
      .select('customerId customerName address phoneNumber buildingId isDigitalized companyId')
      .limit(limitNum)
      .lean();
    res.json({
      success: true,
      data: { customers, count: customers.length }
    });
  } catch (error) {
    console.error("Search customers error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to search customers",
      details: error.message
    });
  }
});

/**
 * GET /property-enumeration/customers/:customerId
 * Get customer details by ID
 */
router.get("/customers/:customerId", propertyEnumerationAuth(), async (req, res) => {
  try {
    const { customerId } = req.params;

    const customer = await Customer.findOne({
      customerId,
      companyId: req.companyId,
      isActive: true
    })
      .populate('digitalizedBy', 'name email')
      .populate('linkedBy', 'name email')
      .lean();

    if (!customer) {
      return res.status(404).json({
        success: false,
        error: "Customer not found",
        details: { customerId }
      });
    }

    let linkedBuilding = null;
    if (customer.buildingId) {
      linkedBuilding = await Building.findOne({
        buildingId: customer.buildingId,
        companyId: req.companyId,
        isActive: true
      })
        .select('buildingId address buildingName propertyType numberOfUnits gpsLatitude gpsLongitude')
        .lean();
    }

    res.json({
      success: true,
      data: {
        customer,
        linkedBuilding
      }
    });
  } catch (error) {
    console.error("Get customer error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to get customer",
      details: error.message
    });
  }
});

/**
 * POST /property-enumeration/customers/:customerId/link
 * Link customer to a building
 */
router.post("/customers/:customerId/link", propertyEnumerationAuth(), async (req, res) => {
  try {
    const { customerId } = req.params;
    const { buildingId } = req.body;

    if (!buildingId) {
      return res.status(400).json({
        success: false,
        error: "Building ID is required"
      });
    }

    // Support lookup by MongoDB _id (mobile app v1.36.0+) OR by customerId string code (legacy)
    let customer;
    const mongooseMod = await import('mongoose');
    if (mongooseMod.default.Types.ObjectId.isValid(customerId)) {
      customer = await Customer.findOne({ _id: customerId, companyId: req.companyId, isActive: true });
    }
    if (!customer) {
      customer = await Customer.findOne({ customerId, companyId: req.companyId, isActive: true });
    }

    if (!customer) {
      return res.status(404).json({
        success: false,
        error: "Customer not found",
        details: { customerId }
      });
    }

    if (customer.buildingId) {
      return res.status(400).json({
        success: false,
        error: "Customer is already linked to a building",
        details: {
          customerId: customer.customerId,
          currentBuildingId: customer.buildingId
        }
      });
    }

    const building = await Building.findOne({
      $or: [
        { buildingId, companyId: req.companyId, isActive: true },
        { arcgisBuildingId: buildingId, companyId: req.companyId, isActive: true }
      ]
    });

    if (!building) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        details: { buildingId }
      });
    }

    // §10.3 Parent-polygon validation:
    // If the caller sent the parent arcgisBuildingId (not a specific unit _id or buildingId),
    // and that polygon has more than one registered unit, reject the request to prevent
    // ambiguous linking. The mobile app always sends the unit _id — this guard is for
    // other callers (manual API calls, third-party integrations, etc.).
    if (building.arcgisBuildingId && req.body.buildingId === building.arcgisBuildingId) {
      const siblingCount = await Building.countDocuments({
        arcgisBuildingId: building.arcgisBuildingId,
        companyId: req.companyId,
        isActive: true
      });
      if (siblingCount > 1) {
        return res.status(400).json({
          success: false,
          error: "This polygon has multiple units. Please specify a unit using its unique building ID or MongoDB _id.",
          details: {
            arcgisBuildingId: building.arcgisBuildingId,
            unitCount: siblingCount,
            hint: "Use GET /buildings?arcgisBuildingId=" + building.arcgisBuildingId + " to list all units, then link using a specific unit's buildingId or _id."
          }
        });
      }
    }

    // Use findByIdAndUpdate to avoid re-validating pre-existing legacy fields
    // (importBatchId, importedBy, customerType case) that predate schema enforcement.
    // Store arcgisBuildingId as the linked reference if available, else fall back to buildingId.
    const linkedRef = building.arcgisBuildingId || building.buildingId;
    const updatedCustomer = await Customer.findByIdAndUpdate(
      customer._id,
      {
        $set: {
          buildingId: linkedRef,
          linkedBuildingId: linkedRef,
          // §11 cross-system contract: store the ArcGIS polygon ID directly on the customer
          arcgisBuildingId: building.arcgisBuildingId || null,
          isDigitalized: true,
          linkedAt: new Date(),
          linkedBy: req.user._id
        }
      },
      { new: true, runValidators: false }
    ).populate("linkedBy", "name email");

    if (!building.linkedCustomerIds.includes(customerId)) {
      building.linkedCustomerIds.push(customerId);
      if (!building.linkedCustomerId) {
        building.linkedCustomerId = customerId;
        building.linkedCustomerName = customer.fullName || customer.name || customer.customerName || '';
      }
      building.lastUpdatedBy = req.user._id;
      building.lastUpdatedAt = new Date();
      await building.save();
    }

    res.json({
      success: true,
      data: {
        customer: updatedCustomer,
        building: {
          buildingId: building.buildingId,
          address: building.address,
          buildingName: building.buildingName
        }
      },
      message: "Customer linked to building successfully"
    });
  } catch (error) {
    console.error("Link customer error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to link customer",
      details: error.message
    });
  }
});

/**
 * DELETE /property-enumeration/customers/:customerId/unlink
 * Unlink customer from building
 */
router.delete("/customers/:customerId/unlink", propertyEnumerationAuth(), async (req, res) => {
  try {
    const { customerId } = req.params;
    const { buildingId: buildingCodeFromBody } = req.body;
    // Support lookup by MongoDB _id (frontend v1.36.0+) OR by customerId code (legacy)
    let customer;
    const mongoose2 = await import('mongoose');
    if (mongoose2.default.Types.ObjectId.isValid(customerId)) {
      customer = await Customer.findOne({ _id: customerId, companyId: req.companyId, isActive: true });
    }
    if (!customer) {
      customer = await Customer.findOne({ customerId, companyId: req.companyId, isActive: true });
    }
    if (!customer) {
      return res.status(404).json({
        success: false,
        error: "Customer not found",
        details: { customerId }
      });
    }

    if (!customer.buildingId) {
      return res.status(400).json({ success: false, message: "Customer is not linked to any building" });
    }
    // Determine which building to unlink from
    const buildingCode = buildingCodeFromBody || customer.buildingId;
    if (!buildingCode) {
      return res.status(400).json({ success: false, message: "No building to unlink from" });
    }
    // Find building by code — support both buildingId and arcgisBuildingId
    const building = await Building.findOne({
      $or: [
        { buildingId: buildingCode, companyId: req.companyId, isActive: true },
        { arcgisBuildingId: buildingCode, companyId: req.companyId, isActive: true }
      ]
    });
    if (!building) {
      return res.status(404).json({ success: false, message: "Building not found" });
    }
    // Clear customer link fields using findByIdAndUpdate to avoid re-validation of legacy fields
    await Customer.findByIdAndUpdate(
      customer._id,
      { $set: { buildingId: null, linkedBuildingId: null, arcgisBuildingId: null, linkedBuildingAddress: null, linkedAt: null, linkedBy: null, isDigitalized: false } },
      { runValidators: false }
    );
    // Clear building link fields
    building.linkedCustomerIds = (building.linkedCustomerIds || []).filter(id => String(id) !== String(customer.customerId) && String(id) !== String(customer._id));
    building.linkedCustomerId = null;
    building.linkedCustomerName = null;
    building.lastUpdatedBy = req.user._id;
    building.lastUpdatedAt = new Date();
    await building.save();
    res.json({
      success: true,
      message: "Customer unlinked successfully"
    });
  } catch (error) {
    console.error("Unlink customer error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to unlink customer",
      details: error.message
    });
  }
});

// FIX: /customers/search route was moved to before /customers/:customerId (see above) to prevent route shadowing.
// The duplicate registration that was here has been removed.

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

async function parseCSV(filePath) {
  return new Promise((resolve, reject) => {
    const customers = [];
    
    fs.createReadStream(filePath)
      .pipe(csv())
      .on('data', (row) => {
        customers.push({
          customerName: row.customerName || row['Customer Name'] || row.name,
          address: row.address || row.Address,
          phoneNumber: row.phoneNumber || row['Phone Number'] || row.phone,
          email: row.email || row.Email
        });
      })
      .on('end', () => resolve(customers))
      .on('error', reject);
  });
}

async function parseExcel(filePath) {
  const workbook = XLSX.readFile(filePath);
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(worksheet);

  return rows.map(row => ({
    customerName: row.customerName || row['Customer Name'] || row.name,
    address: row.address || row.Address,
    phoneNumber: row.phoneNumber || row['Phone Number'] || row.phone,
    email: row.email || row.Email
  }));
}
// Enumeration Session APIs for Property Enumeration System
// Week 3 Implementation - Session Management


/**
 * POST /sessions/start
 * Start a new enumeration session
 * 
 * Request body:
 * {
 *   lotCode: string (required)
 *   notes?: string
 * }
 */
/**
 * POST /sessions/start
 * Start a new enumeration session
 * 
 * Request body:
 * {
 *   lotCode: string (required)
 *   startLocation: {
 *     latitude: number (required, -90 to 90)
 *     longitude: number (required, -180 to 180)
 *   }
 *   notes?: string
 * }
 */
router.post('/sessions/start', propertyEnumerationAuth(), async (req, res) => {
  try {
    const { lotCode, startLocation, notes } = req.body;
    
    // Validation: Lot code
    if (!lotCode) {
      return res.status(400).json({
        success: false,
        error: 'Lot code is required'
      });
    }
    
    // Validation: Start location
    if (!startLocation || typeof startLocation !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'Start location is required',
        details: {
          expected: 'startLocation: { latitude: number, longitude: number }',
          received: startLocation
        }
      });
    }
    
    const { latitude, longitude } = startLocation;
    
    // Validate latitude
    if (typeof latitude !== 'number' || latitude < -90 || latitude > 90) {
      return res.status(400).json({
        success: false,
        error: 'Invalid latitude',
        details: {
          expected: 'number between -90 and 90',
          received: latitude
        }
      });
    }
    
    // Validate longitude
    if (typeof longitude !== 'number' || longitude < -180 || longitude > 180) {
      return res.status(400).json({
        success: false,
        error: 'Invalid longitude',
        details: {
          expected: 'number between -180 and 180',
          received: longitude
        }
      });
    }
    
    // Check if user already has an active session
    const activeSession = await EnumerationSession.findOne({
      userId: req.user._id,
      companyId: req.companyId,
      endTime: null,
      isActive: true
    });
    
    if (activeSession) {
      return res.status(400).json({
        success: false,
        error: 'You already have an active session. Please end it before starting a new one.',
        details: {
          sessionId: activeSession._id,
          startTime: activeSession.startTime,
          lotCode: activeSession.lotCode
        }
      });
    }
    
    // FIX: Admin users may have companyId=null which fails Mongoose required validation.
    // Use 'ADMIN' as a sentinel value so the required constraint is satisfied.
    const sessionCompanyId = req.companyId || 'ADMIN';

    // Create new session with GPS location
    const session = new EnumerationSession({
      userId: req.user._id,
      companyId: sessionCompanyId,
      lotCode,
      startLocation: {
        latitude,
        longitude
      },
      notes: notes || '',
      startTime: new Date(),
      isActive: true
    });
    
    await session.save();
    
    res.status(201).json({
      success: true,
      data: {
        session: {
          sessionId: session._id,
          lotCode: session.lotCode,
          startTime: session.startTime,
          startLocation: session.startLocation,
          notes: session.notes,
          isActive: session.isActive
        }
      },
      message: 'Enumeration session started successfully'
    });
    
  } catch (error) {
    console.error('[SessionAPI] Error starting session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to start enumeration session',
      details: error.message
    });
  }
});

/**
 * POST /sessions/:sessionId/end
 * End an active enumeration session
 * 
 * Request body:
 * {
 *   notes?: string (optional final notes)
 * }
 */
router.post('/sessions/:sessionId/end', propertyEnumerationAuth(), async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { notes } = req.body;
    
    // Find active session
    const session = await EnumerationSession.findOne({
      _id: sessionId,
      userId: req.user._id,
      companyId: req.companyId,
      isActive: true
    });
    
    if (!session) {
      return res.status(404).json({
        success: false,
        error: 'Active session not found',
        details: {
          sessionId
        }
      });
    }
    
    // Calculate session statistics
    const endTime = new Date();
    const durationMs = endTime - session.startTime;
    const durationMinutes = Math.floor(durationMs / 60000);
    
    // Count buildings enumerated during this session
    const buildingsEnumerated = await Building.countDocuments({
      enumeratorId: req.user._id,
      companyId: req.companyId,
      lotCode: session.lotCode,
      enumeratedAt: {
        $gte: session.startTime,
        $lte: endTime
      }
    });
    
    // Update session
    session.endTime = endTime;
    session.durationMinutes = durationMinutes;
    session.buildingsEnumerated = buildingsEnumerated;
    session.isActive = false;
    
    if (notes) {
      session.notes = session.notes ? `${session.notes}\n\nEnd notes: ${notes}` : notes;
    }
    
    await session.save();
    
    res.json({
      success: true,
      data: {
        session: {
          sessionId: session.sessionId,
          lotCode: session.lotCode,
          startTime: session.startTime,
          endTime: session.endTime,
          durationMinutes: session.durationMinutes,
          buildingsEnumerated: session.buildingsEnumerated,
          notes: session.notes,
          isActive: session.isActive
        }
      },
      message: 'Enumeration session ended successfully'
    });
    
  } catch (error) {
    console.error('[SessionAPI] Error ending session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to end enumeration session',
      details: error.message
    });
  }
});

/**
 * GET /sessions
 * List enumeration sessions with pagination and filtering
 * 
 * Query parameters:
 * - page: number (default: 1)
 * - limit: number (default: 20)
 * - lotCode: string (optional filter)
 * - isActive: boolean (optional filter)
 * - startDate: ISO date string (optional filter)
 * - endDate: ISO date string (optional filter)
 */
router.get('/sessions', propertyEnumerationAuth(), async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      lotCode,
      isActive,
      startDate,
      endDate
    } = req.query;
    
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;
    
    // Build query
    const query = {
      companyId: req.companyId
    };
    
    // Filter by user if not admin
    if (req.user.role !== 'admin') {
      query.userId = req.user._id;
    }
    
    if (lotCode) {
      query.lotCode = lotCode;
    }
    
    if (isActive !== undefined) {
      query.isActive = isActive === 'true';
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
    
    // Execute query
    const [sessions, total] = await Promise.all([
      EnumerationSession.find(query)
        .sort({ startTime: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate('userId', 'name email fullName')
        .lean(),
      EnumerationSession.countDocuments(query)
    ]);
    
    res.json({
      success: true,
      data: {
        sessions,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          pages: Math.ceil(total / limitNum)
        }
      }
    });
    
  } catch (error) {
    console.error('[SessionAPI] Error listing sessions:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve enumeration sessions',
      details: error.message
    });
  }
});

/**
 * GET /sessions/statistics
 * Get session statistics for the current user or company
 * 
 * Query parameters:
 * - period: 'day' | 'week' | 'month' | 'all' (default: 'month')
 * - userId: string (optional, admin only)
 */
router.get('/sessions/statistics', propertyEnumerationAuth(), async (req, res) => {
  try {
    const { period = 'month', userId } = req.query;
    
    // Build query
    const query = {
      companyId: req.companyId
    };
    
    // Filter by user
    if (userId && req.user.role === 'admin') {
      query.userId = userId;
    } else {
      query.userId = req.user._id;
    }
    
    // Add date filter based on period
    if (period !== 'all') {
      const now = new Date();
      const startDate = new Date();
      
      switch (period) {
        case 'day':
          startDate.setHours(0, 0, 0, 0);
          break;
        case 'week':
          startDate.setDate(now.getDate() - 7);
          break;
        case 'month':
          startDate.setMonth(now.getMonth() - 1);
          break;
      }
      
      query.startTime = { $gte: startDate };
    }
    
    // Get statistics
    const sessions = await EnumerationSession.find(query).lean();
    
    const statistics = {
      period,
      totalSessions: sessions.length,
      activeSessions: sessions.filter(s => s.isActive).length,
      completedSessions: sessions.filter(s => !s.isActive).length,
      totalBuildingsEnumerated: sessions.reduce((sum, s) => sum + (s.buildingsEnumerated || 0), 0),
      totalDurationMinutes: sessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0),
      averageBuildingsPerSession: 0,
      averageDurationMinutes: 0,
      lotBreakdown: {}
    };
    
    // Calculate averages
    const completedSessions = sessions.filter(s => !s.isActive);
    if (completedSessions.length > 0) {
      statistics.averageBuildingsPerSession = Math.round(
        statistics.totalBuildingsEnumerated / completedSessions.length
      );
      statistics.averageDurationMinutes = Math.round(
        statistics.totalDurationMinutes / completedSessions.length
      );
    }
    
    // Lot breakdown
    sessions.forEach(session => {
      if (!statistics.lotBreakdown[session.lotCode]) {
        statistics.lotBreakdown[session.lotCode] = {
          sessions: 0,
          buildings: 0,
          durationMinutes: 0
        };
      }
      statistics.lotBreakdown[session.lotCode].sessions++;
      statistics.lotBreakdown[session.lotCode].buildings += session.buildingsEnumerated || 0;
      statistics.lotBreakdown[session.lotCode].durationMinutes += session.durationMinutes || 0;
    });
    
    res.json({
      success: true,
      data: {
        statistics
      }
    });
    
  } catch (error) {
    console.error('[SessionAPI] Error getting statistics:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve session statistics',
      details: error.message
    });
  }
});

/**
 * GET /sessions/:sessionId
 * Get detailed information about a specific session
 */
router.get('/sessions/analytics', propertyEnumerationAuth(), async (req, res) => {
  try {
    const {
      startDate,
      endDate,
      groupBy = 'day',
      lotCode,
      userId
    } = req.query;
    
    // Build query
    const query = {
      companyId: req.companyId
    };
    
    // Date range
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    
    query.startTime = {
      $gte: startDate ? new Date(startDate) : thirtyDaysAgo,
      $lte: endDate ? new Date(endDate) : now
    };
    
    // Filters
    if (lotCode) query.lotCode = lotCode;
    if (userId && req.user.role === 'admin') {
      query.userId = userId;
    } else if (req.user.role !== 'admin') {
      query.userId = req.user._id;
    }
    
    // Get sessions
    const sessions = await EnumerationSession.find(query)
      .populate('userId', 'name email fullName')
      .sort({ startTime: 1 })
      .lean();
    
    // Time-series aggregation
    const timeSeries = aggregateTimeSeries(sessions, groupBy);
    
    // Lot breakdown
    const lotBreakdown = aggregateByLot(sessions);
    
    // Supervisor performance
    const supervisorPerformance = aggregateBySupervisor(sessions);
    
    // Overall metrics
    const overall = calculateOverallMetrics(sessions);
    
    res.json({
      success: true,
      data: {
        timeSeries,
        lotBreakdown,
        supervisorPerformance,
        overall,
        filters: {
          startDate: query.startTime.$gte,
          endDate: query.startTime.$lte,
          groupBy,
          lotCode,
          userId
        }
      }
    });
    
  } catch (error) {
    console.error('[AdvancedAnalytics] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve advanced analytics',
      details: error.message
    });
  }
});

/**
 * GET /sessions/analytics/supervisor-performance
 * Detailed supervisor performance metrics
 */
router.get('/sessions/analytics/supervisor-performance', propertyEnumerationAuth(), async (req, res) => {
  try {
    const { startDate, endDate, lotCode } = req.query;
    
    // Build query
    const query = {
      companyId: req.companyId
    };
    
    // Date range
    if (startDate || endDate) {
      query.startTime = {};
      if (startDate) query.startTime.$gte = new Date(startDate);
      if (endDate) query.startTime.$lte = new Date(endDate);
    }
    
    if (lotCode) query.lotCode = lotCode;
    
    // Get sessions
    const sessions = await EnumerationSession.find(query)
      .populate('userId', 'name email fullName')
      .lean();
    
    // Group by supervisor
    const supervisorMap = {};
    
    sessions.forEach(session => {
      const userId = session.userId._id.toString();
      
      if (!supervisorMap[userId]) {
        supervisorMap[userId] = {
          userId,
          name: session.userId.fullName || session.userId.name,
          email: session.userId.email,
          totalSessions: 0,
          activeSessions: 0,
          completedSessions: 0,
          totalBuildings: 0,
          totalDurationMinutes: 0,
          averageSessionDuration: 0,
          averageBuildingsPerSession: 0,
          lotsWorked: new Set(),
          firstSession: session.startTime,
          lastSession: session.startTime
        };
      }
      
      const supervisor = supervisorMap[userId];
      supervisor.totalSessions++;
      supervisor.totalBuildings += session.buildingsEnumerated || 0;
      supervisor.totalDurationMinutes += session.durationMinutes || 0;
      supervisor.lotsWorked.add(session.lotCode);
      
      if (session.isActive) {
        supervisor.activeSessions++;
      } else {
        supervisor.completedSessions++;
      }
      
      if (session.startTime < supervisor.firstSession) {
        supervisor.firstSession = session.startTime;
      }
      if (session.startTime > supervisor.lastSession) {
        supervisor.lastSession = session.startTime;
      }
    });
    
    // Calculate averages and convert Set to array
    const supervisors = Object.values(supervisorMap).map(sup => {
      const completedCount = sup.completedSessions;
      return {
        ...sup,
        lotsWorked: Array.from(sup.lotsWorked),
        lotCount: sup.lotsWorked.size,
        averageSessionDuration: completedCount > 0 
          ? Math.round(sup.totalDurationMinutes / completedCount) 
          : 0,
        averageBuildingsPerSession: completedCount > 0 
          ? Math.round(sup.totalBuildings / completedCount) 
          : 0,
        productivityScore: calculateProductivityScore(sup)
      };
    });
    
    // Sort by productivity score
    supervisors.sort((a, b) => b.productivityScore - a.productivityScore);
    
    res.json({
      success: true,
      data: {
        supervisors,
        summary: {
          totalSupervisors: supervisors.length,
          totalSessions: supervisors.reduce((sum, s) => sum + s.totalSessions, 0),
          totalBuildings: supervisors.reduce((sum, s) => sum + s.totalBuildings, 0)
        }
      }
    });
    
  } catch (error) {
    console.error('[SupervisorPerformance] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve supervisor performance',
      details: error.message
    });
  }
});

/**
 * GET /sessions/analytics/export
 * Export analytics data in various formats
 * 
 * Query parameters:
 * - format: 'csv' | 'excel' | 'pdf' (default: 'csv')
 * - startDate, endDate, lotCode, userId (same as advanced analytics)
 */
router.get('/sessions/analytics/export', propertyEnumerationAuth(), async (req, res) => {
  try {
    const {
      format = 'csv',
      startDate,
      endDate,
      lotCode,
      userId
    } = req.query;
    
    // Build query (same as advanced analytics)
    const query = {
      companyId: req.companyId
    };
    
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    
    query.startTime = {
      $gte: startDate ? new Date(startDate) : thirtyDaysAgo,
      $lte: endDate ? new Date(endDate) : now
    };
    
    if (lotCode) query.lotCode = lotCode;
    if (userId && req.user.role === 'admin') {
      query.userId = userId;
    } else if (req.user.role !== 'admin') {
      query.userId = req.user._id;
    }
    
    // Get sessions
    const sessions = await EnumerationSession.find(query)
      .populate('userId', 'name email fullName')
      .sort({ startTime: -1 })
      .lean();
    
    // Export based on format
    switch (format.toLowerCase()) {
      case 'csv':
        await exportCSV(sessions, res);
        break;
      case 'excel':
      case 'xlsx': // FIX: Accept 'xlsx' as alias for 'excel'
        await exportExcel(sessions, res);
        break;
      case 'pdf':
        await exportPDF(sessions, res);
        break;
      default:
        res.status(400).json({
          success: false,
          error: 'Invalid format. Use csv, excel (or xlsx), or pdf'
        });
    }
    
  } catch (error) {
    console.error('[Export] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to export data',
      details: error.message
    });
  }
});

// ========== Helper Functions ==========

function aggregateTimeSeries(sessions, groupBy) {
  const timeSeriesMap = {};
  
  sessions.forEach(session => {
    const key = getTimeKey(session.startTime, groupBy);
    
    if (!timeSeriesMap[key]) {
      timeSeriesMap[key] = {
        period: key,
        sessions: 0,
        buildings: 0,
        durationMinutes: 0,
        activeSessions: 0,
        completedSessions: 0
      };
    }
    
    timeSeriesMap[key].sessions++;
    timeSeriesMap[key].buildings += session.buildingsEnumerated || 0;
    timeSeriesMap[key].durationMinutes += session.durationMinutes || 0;
    
    if (session.isActive) {
      timeSeriesMap[key].activeSessions++;
    } else {
      timeSeriesMap[key].completedSessions++;
    }
  });
  
  return Object.values(timeSeriesMap).sort((a, b) => 
    new Date(a.period) - new Date(b.period)
  );
}

function aggregateByLot(sessions) {
  const lotMap = {};
  
  sessions.forEach(session => {
    if (!lotMap[session.lotCode]) {
      lotMap[session.lotCode] = {
        lotCode: session.lotCode,
        sessions: 0,
        buildings: 0,
        durationMinutes: 0,
        supervisors: new Set()
      };
    }
    
    lotMap[session.lotCode].sessions++;
    lotMap[session.lotCode].buildings += session.buildingsEnumerated || 0;
    lotMap[session.lotCode].durationMinutes += session.durationMinutes || 0;
    lotMap[session.lotCode].supervisors.add(session.userId._id.toString());
  });
  
  return Object.values(lotMap).map(lot => ({
    ...lot,
    supervisorCount: lot.supervisors.size,
    supervisors: undefined
  }));
}

function aggregateBySupervisor(sessions) {
  const supervisorMap = {};
  
  sessions.forEach(session => {
    const userId = session.userId._id.toString();
    
    if (!supervisorMap[userId]) {
      supervisorMap[userId] = {
        userId,
        name: session.userId.fullName || session.userId.name,
        sessions: 0,
        buildings: 0,
        durationMinutes: 0
      };
    }
    
    supervisorMap[userId].sessions++;
    supervisorMap[userId].buildings += session.buildingsEnumerated || 0;
    supervisorMap[userId].durationMinutes += session.durationMinutes || 0;
  });
  
  return Object.values(supervisorMap).sort((a, b) => b.buildings - a.buildings);
}

function calculateOverallMetrics(sessions) {
  const total = sessions.length;
  const active = sessions.filter(s => s.isActive).length;
  const completed = sessions.filter(s => !s.isActive).length;
  const totalBuildings = sessions.reduce((sum, s) => sum + (s.buildingsEnumerated || 0), 0);
  const totalDuration = sessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
  
  return {
    totalSessions: total,
    activeSessions: active,
    completedSessions: completed,
    totalBuildings,
    totalDurationMinutes: totalDuration,
    averageBuildingsPerSession: completed > 0 ? Math.round(totalBuildings / completed) : 0,
    averageDurationMinutes: completed > 0 ? Math.round(totalDuration / completed) : 0
  };
}

function getTimeKey(date, groupBy) {
  const d = new Date(date);
  
  switch (groupBy) {
    case 'day':
      return d.toISOString().split('T')[0];
    case 'week':
      const weekStart = new Date(d);
      weekStart.setDate(d.getDate() - d.getDay());
      return weekStart.toISOString().split('T')[0];
    case 'month':
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    default:
      return d.toISOString().split('T')[0];
  }
}

function calculateProductivityScore(supervisor) {
  // Weighted score: buildings (50%), sessions (30%), duration efficiency (20%)
  const buildingsScore = supervisor.totalBuildings;
  const sessionsScore = supervisor.totalSessions * 2;
  const efficiencyScore = supervisor.averageBuildingsPerSession * 5;
  
  return buildingsScore + sessionsScore + efficiencyScore;
}

async function exportCSV(sessions, res) {
  // FIX: json2csv Parser throws when given an empty array without explicit fields.
  // Return an empty CSV with headers when there is no data.
  const CSV_FIELDS = ['Session ID', 'Lot Code', 'Supervisor', 'Start Time', 'End Time', 'Duration (minutes)', 'Buildings Enumerated', 'Status'];
  if (!sessions || sessions.length === 0) {
    const parser = new Parser({ fields: CSV_FIELDS });
    const csv = parser.parse([]);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=session-analytics.csv');
    return res.send(csv);
  }
  const data = sessions.map(session => ({
    'Session ID': session._id.toString(),
    'Lot Code': session.lotCode,
    'Supervisor': session.userId.fullName || session.userId.name,
    'Start Time': session.startTime,
    'End Time': session.endTime || 'Active',
    'Duration (minutes)': session.durationMinutes || 0,
    'Buildings Enumerated': session.buildingsEnumerated || 0,
    'Status': session.isActive ? 'Active' : 'Completed'
  }));
  
  const parser = new Parser({ fields: CSV_FIELDS });
  const csv = parser.parse(data);
  
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename=session-analytics.csv');
  res.send(csv);
}

async function exportExcel(sessions, res) {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Session Analytics');
  
  // Headers
  worksheet.columns = [
    { header: 'Session ID', key: 'sessionId', width: 25 },
    { header: 'Lot Code', key: 'lotCode', width: 15 },
    { header: 'Supervisor', key: 'supervisor', width: 25 },
    { header: 'Start Time', key: 'startTime', width: 20 },
    { header: 'End Time', key: 'endTime', width: 20 },
    { header: 'Duration (min)', key: 'duration', width: 15 },
    { header: 'Buildings', key: 'buildings', width: 12 },
    { header: 'Status', key: 'status', width: 12 }
  ];
  
  // Data
  sessions.forEach(session => {
    worksheet.addRow({
      sessionId: session._id.toString(),
      lotCode: session.lotCode,
      supervisor: session.userId.fullName || session.userId.name,
      startTime: session.startTime,
      endTime: session.endTime || 'Active',
      duration: session.durationMinutes || 0,
      buildings: session.buildingsEnumerated || 0,
      status: session.isActive ? 'Active' : 'Completed'
    });
  });
  
  // Style header row
  worksheet.getRow(1).font = { bold: true };
  worksheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF4CAF50' }
  };
  
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename=session-analytics.xlsx');
  
  await workbook.xlsx.write(res);
  res.end();
}

async function exportPDF(sessions, res) {
  const doc = new PDFDocument();
  
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename=session-analytics.pdf');
  
  doc.pipe(res);
  
  // Title
  doc.fontSize(20).text('Session Analytics Report', { align: 'center' });
  doc.moveDown();
  
  // Summary
  const total = sessions.length;
  const active = sessions.filter(s => s.isActive).length;
  const completed = sessions.filter(s => !s.isActive).length;
  const totalBuildings = sessions.reduce((sum, s) => sum + (s.buildingsEnumerated || 0), 0);
  
  doc.fontSize(14).text('Summary', { underline: true });
  doc.fontSize(12);
  doc.text(`Total Sessions: ${total}`);
  doc.text(`Active Sessions: ${active}`);
  doc.text(`Completed Sessions: ${completed}`);
  doc.text(`Total Buildings Enumerated: ${totalBuildings}`);
  doc.moveDown();
  
  // Session list (first 50)
  doc.fontSize(14).text('Recent Sessions', { underline: true });
  doc.fontSize(10);
  
  sessions.slice(0, 50).forEach((session, index) => {
    doc.text(
      `${index + 1}. ${session.lotCode} - ${session.userId.fullName || session.userId.name} - ${session.buildingsEnumerated || 0} buildings`
    );
  });
  
  doc.end();
}

/**
 * GET /property-enumeration/sessions/:sessionId/buildings
 * Get all buildings registered during a specific session
 * Planned endpoint for Session Detail screen (v1.36.0+)
 */
router.get('/sessions/:sessionId/buildings', propertyEnumerationAuth(), async (req, res) => {
  try {
    const { sessionId } = req.params;
    // Find the session (support MongoDB _id or sessionId code)
    let session;
    const mongoose5 = await import('mongoose');
    if (mongoose5.default.Types.ObjectId.isValid(sessionId)) {
      session = await EnumerationSession.findOne({ _id: sessionId, companyId: req.companyId });
    }
    if (!session) {
      session = await EnumerationSession.findOne({ sessionId, companyId: req.companyId });
    }
    if (!session) {
      return res.status(404).json({ success: false, message: "Session not found" });
    }
    // Get buildings created during this session's time window
    const buildings = await Building.find({
      companyId: req.companyId,
      enumeratorId: req.user._id,
      enumeratedAt: {
        $gte: session.startTime || session.createdAt,
        $lte: session.endTime || new Date()
      },
      isActive: true
    }).lean();
    const formattedBuildings = buildings.map(b => ({
      _id: b._id,
      buildingId: b.buildingId,
      address: b.address,
      buildingName: b.buildingName || null,
      lotCode: b.lotCode,
      propertyType: b.propertyType,
      numberOfUnits: b.numberOfUnits,
      gpsLatitude: b.gpsLatitude,
      gpsLongitude: b.gpsLongitude,
      photoUrls: b.photoUrls || [],
      unitCode: b.unitCode || null,
      arcgisBuildingId: b.arcgisBuildingId || null,
      linkedCustomerId: b.linkedCustomerId || null,
      linkedCustomerName: b.linkedCustomerName || null,
      enumeratedAt: b.enumeratedAt,
      createdAt: b.createdAt
    }));
    res.json({
      success: true,
      data: {
        buildings: formattedBuildings,
        total: formattedBuildings.length,
        sessionId: session.sessionId || session._id
      }
    });
  } catch (error) {
    console.error("Get session buildings error:", error);
    res.status(500).json({ success: false, error: "Failed to get session buildings", details: error.message });
  }
});

router.get('/sessions/:sessionId', propertyEnumerationAuth(), async (req, res) => {
  try {
    const { sessionId } = req.params;
    
    // Build query
    const query = {
      sessionId,
      companyId: req.companyId
    };
    
    // Filter by user if not admin
    if (req.user.role !== 'admin') {
      query.userId = req.user._id;
    }
    
    const session = await EnumerationSession.findOne(query)
      .populate('userId', 'name email fullName')
      .lean();
    
    if (!session) {
      return res.status(404).json({
        success: false,
        error: 'Session not found',
        details: { sessionId }
      });
    }
    
    // Get buildings enumerated during this session
    const buildings = await Building.find({
      enumeratorId: session.userId._id,
      companyId: req.companyId,
      lotCode: session.lotCode,
      enumeratedAt: {
        $gte: session.startTime,
        ...(session.endTime && { $lte: session.endTime })
      }
    })
    .select('buildingId address buildingName propertyType numberOfUnits enumeratedAt')
    .lean();
    
    res.json({
      success: true,
      data: {
        session,
        buildings
      }
    });
    
  } catch (error) {
    console.error('[SessionAPI] Error getting session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve session details',
      details: error.message
    });
  }
});





/**
 * GET /sessions/analytics/advanced
 * Advanced session analytics with time-series data
 * 
 * Query parameters:
 * - startDate: ISO date string (default: 30 days ago)
 * - endDate: ISO date string (default: now)
 * - groupBy: 'day' | 'week' | 'month' (default: 'day')
 * - lotCode: string (optional)
 * - userId: string (optional, admin only)
 */

/**
 * POST /property-enumeration/customers/bulk
 * Bulk import customers from a JSON array.
 * Accepts admin, superadmin, cherry_picker roles.
 *
 * Body: { ownerCompanyId: string, customers: Array<{ customerName, address, lotCode, phone?, email?, customerType? }> }
 * Response: { success: true, results: { created, updated, failed, errors[] } }
 */
router.post("/customers/bulk", propertyEnumerationAuth(['admin', 'superadmin', 'cherry_picker']), async (req, res) => {
  try {
    const { ownerCompanyId, customers: customersData } = req.body;

    if (!ownerCompanyId) {
      return res.status(400).json({ success: false, error: 'ownerCompanyId is required' });
    }
    if (!Array.isArray(customersData) || customersData.length === 0) {
      return res.status(400).json({ success: false, error: 'customers array is required and must not be empty' });
    }
    if (customersData.length > 5000) {
      return res.status(400).json({ success: false, error: 'Maximum 5,000 customers per request' });
    }

    // Resolve company — admin may not have one attached, so look up by ownerCompanyId
    let company = req.company;
    if (!company || company.companyId !== ownerCompanyId) {
      const { default: Company } = await import('../../Models/company.js');
      company = await Company.findOne({ companyId: ownerCompanyId }).lean();
      if (!company) {
        return res.status(404).json({ success: false, error: `Company not found: ${ownerCompanyId}` });
      }
    }

    const results = { created: 0, updated: 0, failed: 0, errors: [] };

    for (const row of customersData) {
      const customerName = row.customerName || row.customer_name || row.name || '';
      const address      = row.address || '';
      // Accept both LOT-6 and 6 formats
      const rawLotCode   = String(row.lotCode || row.lot_code || row.Lot_ID || '');
      const lotCode      = rawLotCode.replace(/^LOT-/i, '');

      if (!customerName || !address || !lotCode) {
        results.failed++;
        results.errors.push(`Row missing required fields (customerName, address, lotCode): ${JSON.stringify(row)}`);
        continue;
      }

      try {
        const existing = await Customer.findOne({
          customerName: { $regex: `^${customerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
          address:      { $regex: `^${address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
        });

        if (existing) {
          if (row.phone)        existing.phoneNumber = row.phone;
          if (row.email)        existing.email       = row.email;
          if (row.customerType) existing.customerType = row.customerType;
          existing.lotCode = lotCode;
          await existing.save();
          results.updated++;
        } else {
          // Generate customer ID: use {BUILDING_ID} R1/R2/C1/C2 format if buildingId present
          const bulkBuildingId = row.buildingId || row.building_id || null;
          const bulkType = row.customerType ? (row.customerType.charAt(0).toUpperCase() + row.customerType.slice(1).toLowerCase()) : 'Residential';
          let newId;
          if (row.customerId || row.customer_id) {
            newId = row.customerId || row.customer_id;
          } else if (bulkBuildingId) {
            const bPrefix = bulkType === 'Commercial' ? 'C' : bulkType === 'Industrial' ? 'I' : 'R';
            const bCnt = await Customer.countDocuments({ buildingId: bulkBuildingId, customerType: bulkType, isActive: true });
            newId = `${bulkBuildingId} ${bPrefix}${bCnt + 1}`;
          } else {
            newId = `CUST-${ownerCompanyId}-${lotCode}-${Date.now()}-${Math.random().toString(36).substr(2,6).toUpperCase()}`;
          }
          const batchId = `BULK-${Date.now()}`;
          await Customer.create({
            customerId:    newId,
            customerName,
            address,
            phoneNumber:   row.phone || null,
            email:         row.email || null,
            lotCode,
            buildingId:    bulkBuildingId || undefined,
            companyId:     ownerCompanyId,
            customerType:  bulkType,
            isDigitalized: true,
            digitalizedAt: new Date(),
            digitalizedBy: req.user._id || null,
            importedBy:    req.user._id || req.user.id || 'bulk-import',
            importBatchId: batchId,
            importedFrom:  'bulk-json',
            importedAt:    new Date(),
            isActive:      true,
          });
          results.created++;
        }
      } catch (err) {
        results.failed++;
        results.errors.push(`Error processing "${customerName}": ${err.message}`);
      }
    }

    console.log(`[BulkImport] company=${ownerCompanyId} created=${results.created} updated=${results.updated} failed=${results.failed}`);
    res.json({ success: true, results });
  } catch (error) {
    console.error('[BulkImport] Error:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});


// ── C2: Geographic enrichment endpoint (called by Admin Dashboard triggerGeoBackfill) ──
/**
 * POST /api/v1/property-enumeration/enrich-geo/:arcgisBuildingId
 *
 * Fetches geographic fields from the Footprint Polygon Layer for the given
 * arcgisBuildingId and returns them as JSON. Used by the Admin Dashboard
 * tRPC triggerGeoBackfill procedure to populate MongoDB Building documents.
 *
 * No auth required from internal dashboard calls (internal network only).
 */
router.post('/enrich-geo/:arcgisBuildingId', async (req, res) => {
  const { arcgisBuildingId } = req.params;
  if (!arcgisBuildingId) {
    return res.status(400).json({ success: false, error: 'arcgisBuildingId required' });
  }
  try {
    const { fetchGeoFieldsForBuilding } = await import('../../services/arcgisWriteBack.js');
    const geo = await fetchGeoFieldsForBuilding(decodeURIComponent(arcgisBuildingId));
    if (!geo) {
      return res.status(404).json({ success: false, error: 'Polygon not found in Footprint Layer' });
    }
    // Also update the MongoDB Building document
    await Building.findOneAndUpdate(
      { arcgisBuildingId: decodeURIComponent(arcgisBuildingId) },
      {
        $set: {
          lgaName:   geo.lga_name   || null,
          lgaCode:   geo.lga_code   || null,
          stateCode: geo.state_code || null,
          country:   geo.country    || null,
          wardCode:  geo.ward_code  || null,
          wardName:  geo.ward_name  || null,
        }
      }
    );
    return res.json({ success: true, geo });
  } catch (err) {
    console.error('[EnrichGeo] Error:', err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

/**
 * POST /sessions/end
 * Alternative session end endpoint (sessionId in body instead of URL)
 * 
 * Request body:
 * {
 *   sessionId: string (required)
 *   notes?: string (optional final notes)
 * }
 */
router.post('/sessions/end', propertyEnumerationAuth(), async (req, res) => {
  try {
    const { sessionId, notes } = req.body;
    
    if (!sessionId) {
      return res.status(400).json({
        success: false,
        error: 'Session ID is required in request body'
      });
    }
    
    // Find active session
    const session = await EnumerationSession.findOne({
      _id: sessionId,
      userId: req.user._id,
      companyId: req.companyId,
      isActive: true
    });
    
    if (!session) {
      return res.status(404).json({
        success: false,
        error: 'Active session not found',
        details: {
          sessionId
        }
      });
    }
    
    // Calculate session statistics
    const endTime = new Date();
    const durationMs = endTime - session.startTime;
    const durationMinutes = Math.floor(durationMs / 60000);
    
    // Count buildings enumerated during this session
    const buildingsEnumerated = await Building.countDocuments({
      enumeratorId: req.user._id,
      companyId: req.companyId,
      lotCode: session.lotCode,
      enumeratedAt: {
        $gte: session.startTime,
        $lte: endTime
      }
    });
    
    // Update session
    session.endTime = endTime;
    session.durationMinutes = durationMinutes;
    session.buildingsEnumerated = buildingsEnumerated;
    session.isActive = false;
    
    if (notes) {
      session.notes = session.notes ? `${session.notes}\\n\\nEnd notes: ${notes}` : notes;
    }
    
    await session.save();
    
    res.json({
      success: true,
      data: {
        session: {
          sessionId: session.sessionId,
          lotCode: session.lotCode,
          startTime: session.startTime,
          endTime: session.endTime,
          durationMinutes: session.durationMinutes,
          buildingsEnumerated: session.buildingsEnumerated,
          notes: session.notes,
          isActive: session.isActive
        }
      },
      message: 'Enumeration session ended successfully'
    });
    
  } catch (error) {
    console.error('[SessionAPI] Error ending session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to end enumeration session',
      details: error.message
    });
  }
});

