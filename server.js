// CRITICAL: Set Zoho credentials BEFORE any imports
// This ensures all modules see the correct values
// ZOHO_CLIENT_ID loaded from .env
// ZOHO_CLIENT_SECRET loaded from .env
// ZOHO_REDIRECT_URI loaded from .env

import express from "express";
import dotenv from 'dotenv';
dotenv.config({ override: true });

import bodyParser from "body-parser";
import cors from "cors";
import { createInvoice, getBinType, getPrice } from "./src/utils/invoice.ng.js";
import { sendInvoiceSMS, sendSmsNotificationMonthly } from "./src/utils/sms.js";
import { sendInvoiceEmail, sendNotificationMonthly } from "./src/utils/email.js";
import { createInvoiceZohoBooks, payInvoiceAmount } from "./src/utils/zohoBooks.js";
import { createZohoInvoiceWithRetry } from "./src/utils/zohoRetryHelper.js";
import { exec } from "child_process";
import router from "./src/Routes/V1/route.js";
import mongoose from "mongoose";
import path from "path";
import fs from "fs";
import User from "./src/Models/user.js";
import { createMonthlyBillCronJob, saveData } from "./src/utils/monthlyBilling.js";
import cron from "node-cron";
import MonthlyBillData from "./src/Models/monthlyBillData.js";
import CustomerData from "./src/Models/customerData.js";
import FormSubmission from "./src/Models/formSubmission.js";
import { getPaymentLinks } from "./src/utils/patmentLinkHelper.js";
import multer from "multer";
import { uploadToS3, saveLocally } from "./src/helpers/s3Upload.js";

const app = express();
const __dirname = path.resolve();

mongoose.connect("mongodb://127.0.0.1:27017/arcgis").then(() => {
    console.log("Connected to the database");
}).catch((err) => {
    console.error("Error connecting to the database", err);
});

app.use((req, res, next) => {
    console.log(req.method, req.url);
    next();
});

// Debug middleware for /survey endpoint
app.use((req, res, next) => {
    if (req.path === "/survey" && req.method === "POST") {
        console.log("\n🔍 DEBUG: POST /survey hit middleware BEFORE bodyParser");
        console.log("Path:", req.path);
        console.log("Method:", req.method);
    }
    next();
});

app.use(bodyParser.json());

// Debug middleware AFTER bodyParser
app.use((req, res, next) => {
    if (req.path === "/survey" && req.method === "POST") {
        console.log("\n🔍 DEBUG: POST /survey hit middleware AFTER bodyParser");
        console.log("Body keys:", req.body ? Object.keys(req.body) : "NO BODY");
    }
    next();
});
app.use("*", cors({
  origin: "*",
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  credentials: true
}));


// Serve static files from public directory
app.use(express.static("public"));
//static files


// ============================================================================
// PHOTO UPLOAD CONFIGURATION
// ============================================================================

// Configure multer for temporary file storage
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, '/tmp/uploads/') // Temporary storage
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({
    storage: storage,
    limits: {
        fileSize: 10 * 1024 * 1024 // 10MB max file size
    },
    fileFilter: function (req, file, cb) {
        // Accept images only
        if (!file.mimetype.startsWith('image/')) {
            return cb(new Error('Only image files are allowed!'), false);
        }
        cb(null, true);
    }
});

// Create /tmp/uploads directory if it doesn't exist
if (!fs.existsSync('/tmp/uploads')) {
    fs.mkdirSync('/tmp/uploads', { recursive: true });
}

// ============================================================================
// HELPER FUNCTION: Parse date from "MMM dd, yyyy" format
// ============================================================================
function parseMobileAppDate(dateString) {
    if (!dateString) return new Date();
    
    try {
        // Try parsing as ISO 8601 first
        const isoDate = new Date(dateString);
        if (!isNaN(isoDate.getTime())) {
            return isoDate;
        }
        
        // Parse "MMM dd, yyyy" format (e.g., "Nov 24, 2025")
        const months = {
            'jan': 0, 'feb': 1, 'mar': 2, 'apr': 3, 'may': 4, 'jun': 5,
            'jul': 6, 'aug': 7, 'sep': 8, 'oct': 9, 'nov': 10, 'dec': 11
        };
        
        const parts = dateString.trim().split(/[\s,]+/);
        if (parts.length >= 3) {
            const month = months[parts[0].toLowerCase().substring(0, 3)];
            const day = parseInt(parts[1]);
            const year = parseInt(parts[2]);
            
            if (month !== undefined && !isNaN(day) && !isNaN(year)) {
                return new Date(year, month, day);
            }
        }
        
        // Fallback to current date
        console.warn(`[Date Parse] Failed to parse date: ${dateString}, using current date`);
        return new Date();
    } catch (error) {
        console.error(`[Date Parse] Error parsing date: ${error.message}`);
        return new Date();
    }
}


app.get("/payment/:PaymentId", async (req, res) => {
    const id = req.params.PaymentId;
    if(!id){
        res.status(404).send("Not Found");
    }
    try{
        const Link = await getPaymentLinks(id);
        console.log(Link)
        res.redirect(Link?.paymentLink);
        
    }catch(err){
        res.status(404).send("Not Found");
    }
})

/**
 * cron jobs to send monthly bills
 */
// createMonthlyBillCronJob();
 createMonthlyBillCronJob();

cron.schedule("0 0 1 * *", async () => {
    createMonthlyBillCronJob();
})


/**
 * This is a CORS preflight check
 * It is used to check if the server is willing to accept the request
 */
app.options("/survey", (req, res) => {
   const headers = {
        "Access-Control-Allow-Origin": "https://survey123.arcgis.com",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "3600",
    };
    res.set(headers);
    res.status(200).send("");
});

/**
 * FALLBACK: Mobile app POST /survey without split codes
 * Responds immediately to avoid webhook timeouts; all external API calls run in background.
 */
app.post("/survey", async (req, res) => {
    console.log("\n========== FALLBACK /survey HIT ==========");
    console.log("Time:", new Date().toISOString());

    const data = req.body;
    if (!data?.feature?.attributes) {
        return res.status(400).json({ success: false, error: "Invalid body" });
    }

    const formData = data.feature.attributes;
    console.log("Building:", formData.building_id, "Type:", formData.customer_type);

    // ✅ Respond immediately so Survey123 webhook never times out
    res.json({ success: true, message: "Pickup received", data: { buildingId: formData.building_id, timestamp: new Date().toISOString() } });

    // Process all external API calls in the background
    setImmediate(async () => {
        try {
            const splitCode = formData.customer_type === "residential" ? "PAYT-RESIDENTIAL" : "PAYT-COMMERCIAL";
            const userInfo = {
                fullName: formData.full_name,
                email: formData?.field_50?.toLowerCase().trim() || "billing@mottainai.africa",
                phone_number: formData.phone_number,
            };

            const customer = await CustomerData.findOneAndUpdate(
                { buildingId: formData.building_id },
                { fullName: userInfo.fullName, email: userInfo.email, phone: userInfo.phone_number, buildingId: formData.building_id },
                { upsert: true, new: true }
            );

            // Deduplicate: skip Paystack invoice if one was already created in the last 24h
            const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
            const recentRecord = await MonthlyBillData.findOne({ buildingId: formData.building_id, createdAt: { $gte: oneDayAgo }, isMonthly: false });

            let invoice = null;
            if (!recentRecord) {
                try { invoice = await createInvoice(userInfo, formData, splitCode); }
                catch (e) { console.error("[fallback /survey] Paystack invoice failed:", e.message); }
            } else {
                console.log("[fallback /survey] Skipping duplicate Paystack invoice for", formData.building_id);
            }

            // Zoho invoice (background, non-blocking)
            const quickbookInvoice = await createZohoInvoiceWithRetry(userInfo, formData, { splitCode, paystackInvoiceId: invoice?.id || null });

            let savedRecord;
            try {
                savedRecord = await saveData({
                    userId: customer?._id || "66212f85df2188147c7a81d7",
                    splitCode, amount: getPrice(formData), quantity: formData.bin_qty_per_pickup * 1,
                    nameBin: getBinType(formData), buildingId: formData.building_id,
                    quickbookInvoices: quickbookInvoice?.invoice?.invoice_id,
                    transcationId: invoice?.id, isMonthly: false,
                });
                console.log("✅ [fallback /survey] Saved:", savedRecord?._id);
            } catch (err) {
                console.error("❌ [fallback /survey] Save failed:", err.message);
            }

            try { if (invoice) { sendInvoiceEmail(formData, userInfo, invoice); sendInvoiceSMS(formData, userInfo, invoice); } } catch (e) {}

            try {
                await FormSubmission.create({
                    formId: formData.objectid || formData.globalid || "unknown",
                    supervisorId: formData.supervisor_id || formData.field_worker_id || "unknown",
                    firstPhoto: formData.photo_before || formData.first_photo || "",
                    customerType: formData.customer_type || "unknown",
                    binType: getBinType(formData), wheelieBinType: formData.wheelie_bin_type || "",
                    wheeliePriceCustom: formData.wheelie_price_custom || "",
                    binQuantity: formData.bin_qty_per_pickup || 0,
                    buildingId: formData.building_id || "unknown",
                    pickUpDate: formData.pick_up_date || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
                    secondPhoto: formData.photo_after || formData.second_photo || "",
                    incidentReport: formData.incidence_report || "",
                    userId: customer?._id || "66212f85df2188147c7a81d7",
                });
                console.log("✅ [fallback /survey] FormSubmission saved");
            } catch (e) { console.error("❌ [fallback /survey] FormSubmission save failed:", e.message); }

            console.log("========== [fallback /survey] DONE ==========");
        } catch (bgErr) {
            console.error("❌ [fallback /survey] Background processing error:", bgErr.message);
        }
    });
});

/**
 * Main survey route with split codes (Survey123 webhook target)
 * Responds immediately to avoid webhook timeouts; all external API calls run in background.
 */
app.post("/survey/:splitCodeResidential/:splitCodeCommercial", async (req, res) => {
    console.log("\n========== SURVEY ENDPOINT HIT ==========");
    console.log("Timestamp:", new Date().toISOString());
    console.log("Building ID:", req.body?.feature?.attributes?.building_id);

    const data = req.body;
    if (!data?.feature?.attributes) {
        return res.status(400).json({ success: false, error: "Invalid body" });
    }
    const formData = data.feature.attributes;
    const splitCodeResidential = req.params.splitCodeResidential;
    const splitCodeCommercial = req.params.splitCodeCommercial;
    const splitCode = formData.customer_type === "residential" ? splitCodeResidential : splitCodeCommercial;

    // ✅ Respond immediately so Survey123 webhook never times out
    res.status(200).json({
        success: true,
        message: "Pickup submitted successfully",
        data: { buildingId: formData.building_id, timestamp: new Date().toISOString() }
    });

    // Process all external API calls in the background
    setImmediate(async () => {
        try {
            const userInfo = {
                fullName: formData.full_name,
                email: formData?.field_50?.toLowerCase().trim() || "billing@mottainai.africa",
                phone_number: formData.phone_number,
            };

            const customer = await CustomerData.findOneAndUpdate({ buildingId: formData.building_id }, {
                fullName: userInfo.fullName,
                email: userInfo.email,
                phone: userInfo.phone_number,
                buildingId: formData.building_id,
            }, { upsert: true, new: true });

            // Deduplicate: skip Paystack invoice if one was already created in the last 24h
            const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
            const recentRecord = await MonthlyBillData.findOne({ buildingId: formData.building_id, createdAt: { $gte: oneDayAgo }, isMonthly: false });

            let invoice = null;
            if (!recentRecord) {
                try { invoice = await createInvoice(userInfo, formData, splitCode); }
                catch (err) { console.error("[/survey/:res/:com] Paystack invoice failed:", err.message); }
            } else {
                console.log("[/survey/:res/:com] Skipping duplicate Paystack invoice for", formData.building_id);
            }

            // Zoho invoice (background, non-blocking)
            const quickbookInvoice = await createZohoInvoiceWithRetry(userInfo, formData, { splitCode, paystackInvoiceId: invoice?.id || null });

            let savedRecord = null;
            try {
                savedRecord = await saveData({
                    userId: customer?._id || "66212f85df2188147c7a81d7",
                    splitCode,
                    amount: getPrice(formData),
                    quantity: formData.bin_qty_per_pickup * 1,
                    nameBin: getBinType(formData),
                    buildingId: formData.building_id,
                    quickbookInvoices: quickbookInvoice?.invoice?.invoice_id,
                    transcationId: invoice?.id,
                    isMonthly: false,
                });
                console.log("✅ [/survey/:res/:com] MonthlyBillData saved:", savedRecord?._id);
            } catch (err) {
                console.error("❌ [/survey/:res/:com] Save failed:", err.message);
            }

            try {
                if (invoice) { sendInvoiceEmail(formData, userInfo, invoice); sendInvoiceSMS(formData, userInfo, invoice); }
            } catch (err) { console.error("[/survey/:res/:com] Email/SMS failed:", err.message); }

            try {
                await FormSubmission.create({
                    formId: formData.objectid || formData.globalid || "unknown",
                    supervisorId: formData.supervisor_id || formData.field_worker_id || "unknown",
                    firstPhoto: formData.photo_before || formData.first_photo || "",
                    customerType: formData.customer_type || "unknown",
                    binType: getBinType(formData),
                    wheelieBinType: formData.wheelie_bin_type || "",
                    wheeliePriceCustom: formData.wheelie_price_custom || "",
                    binQuantity: formData.bin_qty_per_pickup || 0,
                    buildingId: formData.building_id || "unknown",
                    pickUpDate: formData.pick_up_date || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
                    secondPhoto: formData.photo_after || formData.second_photo || "",
                    incidentReport: formData.incidence_report || "",
                    userId: customer?._id || "66212f85df2188147c7a81d7",
                });
                console.log("✅ [/survey/:res/:com] FormSubmission saved");
            } catch (err) { console.error("❌ [/survey/:res/:com] FormSubmission save failed:", err.message); }

            console.log("========== [/survey/:res/:com] DONE ==========");
        } catch (bgErr) {
            console.error("❌ [/survey/:res/:com] Background processing error:", bgErr.message);
        }
    });
});

/**
 * Monthly survey route with split codes
 * Responds immediately to avoid webhook timeouts; all processing runs in background.
 */
app.post("/survey/monthly/:splitCodeResidential/:splitCodeCommercial", async (req, res) => {
    const data = req.body;
    if (!data?.feature?.attributes) {
        return res.status(400).json({ success: false, error: "Invalid body" });
    }
    const formData = data.feature.attributes;
    console.log("\n========== MONTHLY SURVEY HIT ==========");
    console.log("Building:", formData.building_id, "Time:", new Date().toISOString());

    // ✅ Respond immediately so Survey123 webhook never times out
    res.status(200).json({ success: true, message: "Monthly pickup received", data: { buildingId: formData.building_id, timestamp: new Date().toISOString() } });

    // Process all work in the background
    setImmediate(async () => {
        try {
            const splitCodeResidential = req.params.splitCodeResidential;
            const splitCodeCommercial = req.params.splitCodeCommercial;
            const splitCode = formData.customer_type === "residential" ? splitCodeResidential : splitCodeCommercial;

            const userInfo = {
                fullName: formData.full_name,
                email: formData?.field_50?.toLowerCase().trim() || "billing@mottainai.africa",
                phone_number: formData.phone_number,
            };

            const customer = await CustomerData.findOneAndUpdate({ buildingId: formData.building_id }, {
                fullName: userInfo.fullName,
                email: userInfo.email,
                phone: userInfo.phone_number,
            }, { upsert: true, new: true });

            await saveData({
                userId: customer?._id || "66212f85df2188147c7a81d7",
                splitCode,
                amount: getPrice(formData),
                quantity: formData.bin_qty_per_pickup * 1,
                nameBin: getBinType(formData),
                buildingId: formData.building_id,
                isMonthly: true,
            });

            try { sendSmsNotificationMonthly(formData, userInfo, getPrice(formData)); } catch (e) {}
            try { sendNotificationMonthly(formData, userInfo, getPrice(formData)); } catch (e) {}

            try {
                await FormSubmission.create({
                    formId: formData.objectid || formData.globalid || "unknown",
                    supervisorId: formData.supervisor_id || formData.field_worker_id || "unknown",
                    firstPhoto: formData.photo_before || formData.first_photo || "",
                    customerType: formData.customer_type || "unknown",
                    binType: getBinType(formData),
                    wheelieBinType: formData.wheelie_bin_type || "",
                    wheeliePriceCustom: formData.wheelie_price_custom || "",
                    binQuantity: formData.bin_qty_per_pickup || 0,
                    buildingId: formData.building_id || "unknown",
                    pickUpDate: formData.pick_up_date || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
                    secondPhoto: formData.photo_after || formData.second_photo || "",
                    incidentReport: formData.incidence_report || "",
                    userId: customer?._id || "66212f85df2188147c7a81d7",
                });
                console.log("✅ [monthly] FormSubmission saved");
            } catch (err) { console.error("❌ [monthly] FormSubmission save failed:", err.message); }

            console.log("✅ [monthly] Background processing complete");
        } catch (bgErr) {
            console.error("❌ [monthly] Background processing error:", bgErr.message);
        }
    });
});


/**
 * This route is used to receive payment from paystack
 * It is called when a payment is successful
 */

app.post("/paystack", async (req, res) => {
    const data = req.body;
    if (data.event === "paymentrequest.success") {
        const transcations = await MonthlyBillData.find({ transcationId: data.data.id });
        transcations.forEach(t => {
            payInvoiceAmount(t.quickbookInvoices)
        });
    }
    res.status(200).send("");
})





/**
 * This route is used to check the health of the server
 * It returns a simple "OK" message
*/
app.get("/health", (req, res) => {
    res.send("OK");
});

app.post("/deploy", (req, res) => {
    exec("./deploy.sh", (error, stdout, stderr) => {
        if (error) {
            console.error(`exec error: ${error}`);
            return;
        }
        console.log(`stdout: ${stdout}`);
        console.error(`stderr: ${stderr}`);
    });
    res.status(200).send("Deploying");
});


// API endpoint to get customers for a building with R1/B1 labels
app.get('/api/v1/buildings/:buildingId/customers', async (req, res) => {
    try {
        const { buildingId } = req.params;
        
        // Find all customers for this building
        const customers = await CustomerData.find({ buildingId }).sort({ createdAt: 1 });
        
        if (customers.length === 0) {
            return res.json({
                success: true,
                buildingId,
                hasCustomers: false,
                customerCount: 0,
                customers: []
            });
        }
        
        // Generate R1/B1 labels based on customer type and order
        let residentialCount = 0;
        let businessCount = 0;
        
        const customersWithLabels = customers.map((customer) => {
            // Determine customer type from email domain or default to residential
            const isBusinessEmail = customer.email && (
                customer.email.includes('@company.') || 
                customer.email.includes('@business.') ||
                customer.email.includes('@corp.')
            );
            
            const customerType = isBusinessEmail ? 'B' : 'R';
            
            // Increment counter for this type
            let label;
            if (customerType === 'R') {
                residentialCount++;
                label = 'R' + residentialCount;
            } else {
                businessCount++;
                label = 'B' + businessCount;
            }
            
            return {
                _id: customer._id,
                fullName: customer.fullName,
                email: customer.email,
                phone: customer.phone,
                buildingId: customer.buildingId,
                customerLabel: label,
                customerType: customerType === 'R' ? 'Residential' : 'Business',
                createdAt: customer.createdAt
            };
        });
        
        res.json({
            success: true,
            buildingId,
            hasCustomers: true,
            customerCount: customers.length,
            customers: customersWithLabels,
            labels: customersWithLabels.map(c => c.customerLabel).join(', ')
        });
        
    } catch (error) {
        console.error('Error fetching building customers:', error);
        res.status(500).json({
            success: false,
            error: 'Failed to fetch building customers',
            message: error.message
        });
    }
});

// API endpoint to check if building has customers (for duplicate detection)
app.get('/api/v1/buildings/:buildingId/check', async (req, res) => {
    try {
        const { buildingId } = req.params;
        
        const customerCount = await CustomerData.countDocuments({ buildingId });
        const hasCustomers = customerCount > 0;
        
        if (hasCustomers) {
            const customers = await CustomerData.find({ buildingId }).select('fullName email').sort({ createdAt: 1 });
            
            // Generate labels for existing customers
            let rCount = 0;
            let bCount = 0;
            const existingCustomers = customers.map((c) => {
                const isBusinessEmail = c.email && (
                    c.email.includes('@company.') || 
                    c.email.includes('@business.') ||
                    c.email.includes('@corp.')
                );
                const type = isBusinessEmail ? 'B' : 'R';
                let label;
                if (type === 'R') {
                    rCount++;
                    label = 'R' + rCount;
                } else {
                    bCount++;
                    label = 'B' + bCount;
                }
                return {
                    name: c.fullName,
                    email: c.email,
                    label: label
                };
            });
            
            return res.json({
                success: true,
                buildingId,
                hasCustomers: true,
                customerCount,
                message: 'This building already has ' + customerCount + ' customer(s). Are you creating a new customer account?',
                existingCustomers: existingCustomers
            });
        }
        
        res.json({
            success: true,
            buildingId,
            hasCustomers: false,
            customerCount: 0,
            message: 'No existing customers for this building'
        });
        
    } catch (error) {
        console.error('Error checking building:', error);
        res.status(500).json({
            success: false,
            error: 'Failed to check building',
            message: error.message
        });
    }
});


app.use(router);

// ============================================================================
// ZOHO OAUTH ENDPOINTS
// ============================================================================

app.get("/zoho/authorize", (req, res) => {
    const ZOHO_CLIENT_ID = process.env.ZOHO_CLIENT_ID;
    const ZOHO_REDIRECT_URI = process.env.ZOHO_REDIRECT_URI;
    
    if (!ZOHO_CLIENT_ID || !ZOHO_REDIRECT_URI) {
        return res.status(500).json({
            success: false,
            error: "Zoho OAuth credentials not configured"
        });
    }
    
    const authUrl = `https://accounts.zoho.com/oauth/v2/auth?` +
        `scope=ZohoBooks.fullaccess.all&` +
        `client_id=${ZOHO_CLIENT_ID}&` +
        `response_type=code&` +
        `redirect_uri=${encodeURIComponent(ZOHO_REDIRECT_URI)}&` +
        `access_type=offline&` +
        `prompt=consent`;
    
    console.log("🔐 Redirecting to Zoho OAuth authorization...");
    res.redirect(authUrl);
});

app.get("/zoho/callback", async (req, res) => {
    const { code, error } = req.query;
    
    if (error) {
        console.error("❌ Zoho OAuth error:", error);
        return res.status(400).send(`<html><body style="font-family: Arial; padding: 50px; text-align: center;"><h1 style="color: red;">❌ Authorization Failed</h1><p>Error: ${error}</p><p><a href="/zoho/authorize">Try again</a></p></body></html>`);
    }
    
    if (!code) {
        return res.status(400).send(`<html><body style="font-family: Arial; padding: 50px; text-align: center;"><h1 style="color: red;">❌ Missing Authorization Code</h1><p><a href="/zoho/authorize">Start authorization</a></p></body></html>`);
    }
    
    try {
        console.log("🔐 Exchanging authorization code for tokens...");
        
        const ZOHO_CLIENT_ID = process.env.ZOHO_CLIENT_ID;
        const ZOHO_CLIENT_SECRET = process.env.ZOHO_CLIENT_SECRET;
        const ZOHO_REDIRECT_URI = process.env.ZOHO_REDIRECT_URI;
        
        const tokenUrl = `https://accounts.zoho.com/oauth/v2/token`;
        const params = new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: ZOHO_CLIENT_ID,
            client_secret: ZOHO_CLIENT_SECRET,
            redirect_uri: ZOHO_REDIRECT_URI,
            code: code
        });
        
        const response = await axios.post(tokenUrl, params, {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
        
        const tokenData = {
            access_token: response.data.access_token,
            refresh_token: response.data.refresh_token,
            expires_in: response.data.expires_in || 3600,
            token_type: response.data.token_type || 'Bearer',
            createdAt: new Date()
        };
        
        await ZohoToken.create(tokenData);
        
        console.log("✅ Zoho tokens saved successfully!");
        
        res.send(`<html><body style="font-family: Arial; padding: 50px; text-align: center;"><h1 style="color: green;">✅ Authorization Successful!</h1><p>Zoho Books integration is now active.</p><p>Access token expires in: <strong>${tokenData.expires_in} seconds</strong></p><p><a href="/zoho/status">Check Zoho Status</a></p></body></html>`);
    } catch (error) {
        console.error("❌ Failed to exchange authorization code:", error.response?.data || error.message);
        res.status(500).send(`<html><body style="font-family: Arial; padding: 50px; text-align: center;"><h1 style="color: red;">❌ Token Exchange Failed</h1><p>Error: ${error.response?.data?.error || error.message}</p><p><a href="/zoho/authorize">Try again</a></p></body></html>`);
    }
});

app.get("/zoho/status", async (req, res) => {
    try {
        const tokenRecord = await ZohoToken.findOne().sort({ createdAt: -1 });
        
        if (!tokenRecord) {
            return res.send(`<html><body style="font-family: Arial; padding: 50px; text-align: center;"><h1 style="color: red;">❌ Not Authorized</h1><p>No Zoho tokens found in database.</p><p><a href="/zoho/authorize" style="background: #4F46E5; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Authorize Now</a></p></body></html>`);
        }
        
        const expiresAt = new Date(tokenRecord.createdAt.getTime() + (tokenRecord.expires_in - 300) * 1000);
        const now = new Date();
        const isExpired = now >= expiresAt;
        const timeRemaining = Math.max(0, Math.floor((expiresAt - now) / 1000));
        
        res.send(`<html><body style="font-family: Arial; padding: 50px;"><h1 style="color: ${isExpired ? 'orange' : 'green'};">${isExpired ? '⚠️ Token Expired' : '✅ Active'}</h1><table style="margin: 20px 0; border-collapse: collapse;"><tr><td style="padding: 10px; border: 1px solid #ddd;"><strong>Token Created:</strong></td><td style="padding: 10px; border: 1px solid #ddd;">${tokenRecord.createdAt.toISOString()}</td></tr><tr><td style="padding: 10px; border: 1px solid #ddd;"><strong>Expires In:</strong></td><td style="padding: 10px; border: 1px solid #ddd;">${tokenRecord.expires_in} seconds</td></tr><tr><td style="padding: 10px; border: 1px solid #ddd;"><strong>Time Remaining:</strong></td><td style="padding: 10px; border: 1px solid #ddd;">${timeRemaining} seconds</td></tr><tr><td style="padding: 10px; border: 1px solid #ddd;"><strong>Status:</strong></td><td style="padding: 10px; border: 1px solid #ddd;">${isExpired ? 'Will refresh on next API call' : 'Active'}</td></tr></table>${isExpired ? '<p style="color: orange;">⚠️ Token will be automatically refreshed on the next API call.</p>' : ''}<p><a href="/zoho/authorize">Re-authorize</a></p></body></html>`);
    } catch (error) {
        console.error("Error checking Zoho status:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================================
// MOBILE APP V3.0.0 ENDPOINT
// ============================================================================

// ============================================================================
// FORMS SUBMIT ENDPOINT (Replace the existing endpoint)
// ============================================================================
app.post("/forms/submit", upload.fields([
    { name: 'firstPhoto', maxCount: 1 },
    { name: 'secondPhoto', maxCount: 1 }
]), async (req, res) => {
    try {
        console.log("\n========== /forms/submit START ==========");
        console.log("Request body:", req.body);
        console.log("Files:", req.files);
        
        const formData = req.body;
        
        // Validate required fields
        if (!formData.customerName || !formData.binType || !formData.buildingId) {
            return res.status(400).json({
                success: false,
                error: "Missing required fields: customerName, binType, buildingId"
            });
        }
        
        const binType = formData.binType;
        const binQuantity = parseInt(formData.binQuantity) || 1;
        const customerType = formData.customerType || "PAYT - Residential";
        const socioClass = formData.socioClass || "medium";
        
        // Calculate amount based on pricing logic
        let pricePerBin = 2000; // Default: Medium Residential
        
        // RESIDENTIAL PRICING (based on socio-economic class)
        if (customerType.toLowerCase().includes("residential") || customerType.toLowerCase().includes("payt")) {
            if (socioClass.toLowerCase().includes("low")) {
                pricePerBin = 1000;  // Low Residential
            } else if (socioClass.toLowerCase().includes("medium") || socioClass.toLowerCase().includes("mid")) {
                pricePerBin = 2000;  // Medium Residential
            } else if (socioClass.toLowerCase().includes("high")) {
                pricePerBin = 3000;  // High Residential
            }
        }
        // COMMERCIAL PRICING (based on bin type)
        else if (customerType.toLowerCase().includes("commercial") || customerType.toLowerCase().includes("business")) {
            const bin = binType.toUpperCase();
            if (bin.includes("240") && bin.includes("WHEELIE")) {
                pricePerBin = 6000;  // 240 LITRE WHEELIE BIN
            } else if (bin.includes("1100") || bin.includes("MAMMOTH")) {
                pricePerBin = 35000;  // 1100 LITRE MAMMOTH
            } else if (bin.includes("6") && bin.includes("CBM")) {
                pricePerBin = 100000;  // 6 CBM SKIP BIN
            } else if (bin.includes("10") && bin.includes("CBM")) {
                pricePerBin = 150000;  // 10 CBM SKIP BIN
            } else if (bin.includes("27") && bin.includes("DINO")) {
                pricePerBin = 270000;  // 27 CBM DINO BIN
            } else if (bin.includes("COMPACTOR") || (bin.includes("7") && bin.includes("11"))) {
                pricePerBin = 380000;  // 7-11 TONNE COMPACTOR
            } else {
                pricePerBin = 6000;  // Default commercial (wheelie bin)
            }
        }
        
        const totalAmount = pricePerBin * binQuantity;
        
        console.log("Pricing:", {
            customerType,
            socioClass,
            binType,
            binQuantity,
            pricePerBin,
            totalAmount
        });
        
        // Parse pickup date from "MMM dd, yyyy" format
        const pickupDate = parseMobileAppDate(formData.pickUpDate);
        console.log("Pickup date:", pickupDate.toISOString());
        
        // Handle photo uploads
        let firstPhotoUrl = null;
        let secondPhotoUrl = null;
        
        if (req.files) {
            try {
                // Upload first photo
                if (req.files.firstPhoto && req.files.firstPhoto[0]) {
                    const file = req.files.firstPhoto[0];
                    try {
                        firstPhotoUrl = await uploadToS3(file, 'pickups');
                        console.log("✅ First photo uploaded to S3:", firstPhotoUrl);
                    } catch (s3Error) {
                        console.warn("⚠️ S3 upload failed, saving locally:", s3Error.message);
                        firstPhotoUrl = saveLocally(file, 'uploads/pickups');
                    }
                }
                
                // Upload second photo
                if (req.files.secondPhoto && req.files.secondPhoto[0]) {
                    const file = req.files.secondPhoto[0];
                    try {
                        secondPhotoUrl = await uploadToS3(file, 'pickups');
                        console.log("✅ Second photo uploaded to S3:", secondPhotoUrl);
                    } catch (s3Error) {
                        console.warn("⚠️ S3 upload failed, saving locally:", s3Error.message);
                        secondPhotoUrl = saveLocally(file, 'uploads/pickups');
                    }
                }
            } catch (uploadError) {
                console.error("❌ Photo upload error:", uploadError.message);
                // Continue without photos
            }
        }
        
        // Create or update customer record
        const customer = await CustomerData.findOneAndUpdate(
            { buildingId: formData.buildingId },
            {
                fullName: formData.customerName,
                email: formData.customerEmail || "billing@mottainai.africa",
                phone: formData.customerPhone || "",
                buildingId: formData.buildingId,
                address: formData.customerAddress || "",
                customerType: customerType
            },
            { upsert: true, new: true }
        );
        
        console.log("✅ Customer saved:", customer._id);
        
        // Sync to Zoho Books
        const isCommercial = customerType.toLowerCase().includes("business") || customerType.toLowerCase().includes("commercial");
        const splitCode = isCommercial ? "PAYT-COMMERCIAL" : "PAYT-RESIDENTIAL";
        
        let zohoInvoice = null;
        let zohoSyncStatus = 'pending';
        let zohoSyncError = null;
        
        try {
            const userInfo = {
                fullName: formData.customerName,
                email: formData.customerEmail || "billing@mottainai.africa",
                phone_number: formData.customerPhone || ""
            };
            
            const zohoFormData = {
                building_id: formData.buildingId,
                customer_type: isCommercial ? "commercial" : "residential",
                bin_type: binType,
                bin_qty_per_pickup: binQuantity,
                full_name: formData.customerName,
                phone_number: formData.customerPhone || "",
                field_50: formData.customerEmail || "billing@mottainai.africa",
                pickup_date: formData.pickUpDate
            };
            
            zohoInvoice = await createZohoInvoiceWithRetry(userInfo, zohoFormData, {
                splitCode,
                paystackInvoiceId: null
            });
            
            if (zohoInvoice?.invoice?.invoice_id) {
                console.log("✅ Zoho invoice created:", zohoInvoice.invoice.invoice_id);
                zohoSyncStatus = 'success';
            }
        } catch (error) {
            console.error("❌ Zoho invoice creation failed:", error.message);
            zohoSyncStatus = 'failed';
            zohoSyncError = error.message;
        }
        
        // Save to MonthlyBillData
        let savedRecord;
        try {
            savedRecord = await saveData({
                userId: customer._id,
                splitCode: splitCode,
                amount: totalAmount,
                quantity: binQuantity,
                nameBin: binType,
                buildingId: formData.buildingId,
                quickbookInvoices: zohoInvoice?.invoice?.invoice_id || null,
                transcationId: null,
                isMonthly: false,
                pickupDate: pickupDate
            });
            console.log("✅ Monthly billing record saved:", savedRecord._id);
        } catch (err) {
            console.error("❌ Failed to save monthly billing record:", err.message);
            throw new Error("Failed to save billing record: " + err.message);
        }
        
        // Save to FormSubmission
        try {
            await FormSubmission.create({
                formId: formData.buildingId + "-" + Date.now(),
                supervisorId: formData.userId || "unknown",
                // Photo paths (backward compatibility)
                firstPhoto: formData.firstPhoto || "",
                secondPhoto: formData.secondPhoto || "",
                // Photo URLs (new)
                firstPhotoUrl: firstPhotoUrl,
                secondPhotoUrl: secondPhotoUrl,
                // Customer information
                customerName: formData.customerName,
                customerEmail: formData.customerEmail || "",
                customerPhone: formData.customerPhone || "",
                customerAddress: formData.customerAddress || "",
                customerType: customerType,
                socioClass: socioClass,
                // Company information (for commercial)
                companyId: formData.companyId || "",
                companyName: formData.companyName || "",
                // Bin information
                binType: binType,
                wheelieBinType: formData.wheelieBinType || "",
                wheeliePriceCustom: "",
                binQuantity: binQuantity,
                // Location
                buildingId: formData.buildingId,
                latitude: parseFloat(formData.latitude) || 0,
                longitude: parseFloat(formData.longitude) || 0,
                // Pickup details
                pickUpDate: pickupDate,
                amount: totalAmount,
                incidentReport: formData.incidentReport || "",
                // User
                userId: customer._id,
                // ArcGIS & Geographic Enrichment Fields
                arcgisBuildingId: formData.arcgisBuildingId || null,
                lotCode: formData.lotCode || null,
                lgaName: formData.lgaName || null,
                lgaCode: formData.lgaCode || null,
                stateCode: formData.stateCode || null,
                country: formData.country || null,
                wardCode: formData.wardCode || null,
                wardName: formData.wardName || null,
                // Zoho integration
                zohoInvoiceId: zohoInvoice?.invoice?.invoice_id || null,
                zohoSyncStatus: zohoSyncStatus,
                zohoSyncError: zohoSyncError,
                // Timestamps
                createdAt: new Date(formData.createdAt || Date.now())
            });
            console.log("✅ FormSubmission saved");
        } catch (e) {
            console.error("❌ Failed to save form submission:", e.message);
        }
        
        console.log("========== /forms/submit COMPLETE ==========\n");
        
        // Return success response
        res.json({
            success: true,
            message: "Pickup submitted successfully",
            data: {
                pickupId: savedRecord._id,
                customerId: customer._id,
                buildingId: formData.buildingId,
                amount: totalAmount,
                pickupDate: pickupDate.toISOString(),
                firstPhotoUrl: firstPhotoUrl,
                secondPhotoUrl: secondPhotoUrl,
                zohoInvoiceId: zohoInvoice?.invoice?.invoice_id || null,
                zohoSyncStatus: zohoSyncStatus
            }
        });
        
    } catch (error) {
        console.error("❌ Error processing form submission:", error);
        res.status(500).json({
            success: false,
            error: error.message,
            details: "Failed to process pickup submission"
        });
    }
});


// ============================================================================
// PICKUP DETAILS API
// ============================================================================

app.get("/api/pickups/:id", async (req, res) => {
    try {
        const pickup = await FormSubmission.findById(req.params.id);
        
        if (!pickup) {
            return res.status(404).json({ success: false, error: "Pickup not found" });
        }
        
        const customer = await CustomerData.findById(pickup.userId);
        
        const pickupDetails = {
            id: pickup._id,
            customer: {
                name: pickup.customerName || customer?.fullName || "Unknown",
                email: pickup.customerEmail || customer?.email || "",
                phone: pickup.customerPhone || customer?.phone || "",
                address: pickup.customerAddress || customer?.address || "",
                type: pickup.customerType || "PAYT - Residential"
            },
            pickup: {
                buildingId: pickup.buildingId, date: pickup.pickUpDate, binType: pickup.binType,
                wheelieBinType: pickup.wheelieBinType || "", quantity: pickup.binQuantity,
                amount: pickup.amount || 0, incidentReport: pickup.incidentReport || ""
            },
            photos: { before: pickup.firstPhoto || "", after: pickup.secondPhoto || "" },
            location: { latitude: pickup.latitude || 0, longitude: pickup.longitude || 0 },
            metadata: {
                supervisorId: pickup.supervisorId, formId: pickup.formId,
                createdAt: pickup.createdAt, submittedAt: pickup.createdAt
            }
        };
        
        res.json({ success: true, data: pickupDetails });
        
    } catch (error) {
        console.error("Error fetching pickup details:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get("/api/pickups", async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 50;
        const skip = (page - 1) * limit;
        
        const pickups = await FormSubmission.find()
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .select('_id customerName buildingId pickUpDate amount binType binQuantity customerType createdAt');
        
        const total = await FormSubmission.countDocuments();
        
        res.json({
            success: true,
            data: {
                pickups: pickups,
                pagination: { page: page, limit: limit, total: total, pages: Math.ceil(total / limit) }
            }
        });
        
    } catch (error) {
        console.error("Error fetching pickups:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ========== CUSTOMER CONTACT MANAGEMENT API ==========

/**
 * GET /api/v1/customer/contact/:buildingId
 * Get customer contact information for a building with edit permissions
 * Returns the most recent contact info and whether it can be edited
 */
app.get('/api/v1/customer/contact/:buildingId', async (req, res) => {
    try {
        const { buildingId } = req.params;
        
        // Find the most recent customer record for this building
        const customer = await CustomerData.findOne({ buildingId })
            .sort({ createdAt: -1 })
            .select('fullName email phone contactSource lastUpdatedBy createdAt updatedAt');
        
        if (!customer) {
            return res.json({
                success: true,
                buildingId,
                hasContact: false,
                contact: null,
                canEdit: true,  // No existing contact, can create new
                message: 'No contact information found for this building'
            });
        }
        
        // Determine if contact info can be edited
        // ArcGIS entries cannot be edited by field workers
        const canEdit = customer.contactSource !== 'arcgis';
        
        res.json({
            success: true,
            buildingId,
            hasContact: true,
            contact: {
                fullName: customer.fullName,
                email: customer.email,
                phone: customer.phone,
                source: customer.contactSource,
                lastUpdatedBy: customer.lastUpdatedBy,
                lastUpdated: customer.updatedAt
            },
            canEdit,
            message: canEdit 
                ? 'Contact information can be edited' 
                : 'Contact information is locked (managed by ArcGIS)'
        });
        
    } catch (error) {
        console.error('Error fetching customer contact:', error);
        res.status(500).json({
            success: false,
            error: 'Failed to fetch customer contact',
            message: error.message
        });
    }
});

/**
 * POST /api/v1/customer/contact
 * Update or create customer contact information
 * Respects source priority: arcgis > field_worker
 */
app.post('/api/v1/customer/contact', async (req, res) => {
    try {
        const { buildingId, fullName, email, phone, source, userId } = req.body;
        
        // Validate required fields
        if (!buildingId || !fullName) {
            return res.status(400).json({
                success: false,
                error: 'Missing required fields: buildingId, fullName'
            });
        }
        
        // Default source to field_worker if not specified
        const contactSource = source || 'field_worker';
        
        // Find existing customer record
        const existingCustomer = await CustomerData.findOne({ buildingId })
            .sort({ createdAt: -1 });
        
        // Check if update is allowed
        if (existingCustomer && existingCustomer.contactSource === 'arcgis' && contactSource === 'field_worker') {
            return res.status(403).json({
                success: false,
                error: 'Cannot edit contact information',
                message: 'This contact information is managed by ArcGIS and cannot be edited by field workers'
            });
        }
        
        // Update or create customer record
        const customerData = {
            buildingId,
            fullName,
            email: email || existingCustomer?.email || 'billing@mottainai.africa',
            phone: phone || existingCustomer?.phone || '08000000000',
            contactSource,
            lastUpdatedBy: userId || 'unknown',
            updatedAt: new Date()
        };
        
        const customer = await CustomerData.findOneAndUpdate(
            { buildingId },
            customerData,
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );
        
        res.json({
            success: true,
            message: 'Customer contact information updated successfully',
            customer: {
                _id: customer._id,
                buildingId: customer.buildingId,
                fullName: customer.fullName,
                email: customer.email,
                phone: customer.phone,
                source: customer.contactSource,
                canEdit: customer.contactSource !== 'arcgis'
            }
        });
        
    } catch (error) {
        console.error('Error updating customer contact:', error);
        res.status(500).json({
            success: false,
            error: 'Failed to update customer contact',
            message: error.message
        });
    }
});
// ============================================================================
// ARCGIS CUSTOMER LAYER SYNC
// ============================================================================

/**
 * POST /api/v1/customer/synchronize
 *
 * After a pickup is saved, call this endpoint to write geographic enrichment
 * fields (lga_name, lga_code, state_code, ward_code, ward_name, Lat, Long)
 * back to the ArcGIS Customer Layer.
 *
 * Body:
 *   buildingId        {string}  — ArcGIS building_id (required)
 *   flatNo            {string}  — unit code e.g. R1, C1 (optional)
 *   lat               {number}  — WGS84 latitude  (required)
 *   lon               {number}  — WGS84 longitude (required)
 *   lgaName           {string}  — LGA name
 *   lgaCode           {string}  — LGA code
 *   stateCode         {string}  — State code
 *   wardCode          {string}  — Ward code
 *   wardName          {string}  — Ward name
 *   country           {string}  — Country
 *   // Any additional customer attributes (business_name, first_name, etc.)
 */
const ARCGIS_CUSTOMER_URL =
    'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Customer_Layer_gdb/FeatureServer/0';
const ARCGIS_API_KEY =
    'AAPTxy8BH1VEsoebNVZXo8HurDkT4HeplNOm_pLCsV2-wHXD7esJFqWCGo3oDxTaOVO68fIzhjQ4gSKqccl-uynuHunhlN5t3E_x5N010mOKYQRyFm3vYXqvila3dJ3Ax81DMK2WyxFt6mqhwzxdkdhmm7USv7-cQi07L_22-MTRC95Rns1BHueP3kR_yXyAyh1WEFAm9Q7KFELPkRpT_5cjWvbDo2rWZhtHOb5xFr_7bOA.AT1_n5wNkDcc';

async function upsertArcGISCustomer({ buildingId, flatNo, lat, lon, extraAttrs }) {
    const geometry = { x: lon, y: lat, spatialReference: { wkid: 4326 } };
    const attrs = {
        building_id: buildingId,
        Lat: lat,
        Long: lon,
        ...(flatNo ? { flat_no: flatNo } : {}),
        ...extraAttrs,
    };

    // 1. Query for existing record
    const whereClause = flatNo
        ? `building_id='${buildingId.replace(/'/g, "''")}' AND flat_no='${flatNo.replace(/'/g, "''")}' `
        : `building_id='${buildingId.replace(/'/g, "''")}'`;

    const queryParams = new URLSearchParams({
        where: whereClause,
        outFields: 'OBJECTID',
        returnGeometry: 'false',
        resultRecordCount: '1',
        f: 'json',
    });

    const queryRes = await fetch(`${ARCGIS_CUSTOMER_URL}/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: queryParams.toString(),
    });
    const queryData = await queryRes.json();
    const features = queryData.features || [];

    if (features.length > 0) {
        // 2a. UPDATE
        const objectId = features[0].attributes.OBJECTID;
        const updateFeature = { geometry, attributes: { OBJECTID: objectId, ...attrs } };
        const updateParams = new URLSearchParams({
            features: JSON.stringify([updateFeature]),
            rollbackOnFailure: 'true',
            f: 'json',
        });
        const updateRes = await fetch(`${ARCGIS_CUSTOMER_URL}/updateFeatures`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: updateParams.toString(),
        });
        const updateData = await updateRes.json();
        if (updateData.error) throw new Error(`ArcGIS updateFeatures: ${JSON.stringify(updateData.error)}`);
        const success = updateData.updateResults?.[0]?.success ?? false;
        console.log(`[ArcGIS] Customer updated (objectId=${objectId}), success=${success}`);
        return { action: 'updated', objectId, success };
    } else {
        // 2b. INSERT
        const addFeature = { geometry, attributes: attrs };
        const addParams = new URLSearchParams({
            features: JSON.stringify([addFeature]),
            rollbackOnFailure: 'true',
            f: 'json',
        });
        const addRes = await fetch(`${ARCGIS_CUSTOMER_URL}/addFeatures`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: addParams.toString(),
        });
        const addData = await addRes.json();
        if (addData.error) throw new Error(`ArcGIS addFeatures: ${JSON.stringify(addData.error)}`);
        const newObjectId = addData.addResults?.[0]?.objectId;
        const success = addData.addResults?.[0]?.success ?? false;
        console.log(`[ArcGIS] Customer added (objectId=${newObjectId}), success=${success}`);
        return { action: 'added', objectId: newObjectId, success };
    }
}

// Alias without /api/v1 prefix (for Nginx proxy that strips the prefix)
app.post('/customer/synchronize', async (req, res) => {
    req.url = '/api/v1/customer/synchronize'; // for logging
    return customerSynchronizeHandler(req, res);
});
async function customerSynchronizeHandler(req, res) {
    console.log('\n========== POST /api/v1/customer/synchronize ==========');
    try {
        const {
            buildingId,
            flatNo,
            lat,
            lon,
            lgaName,
            lgaCode,
            stateCode,
            wardCode,
            wardName,
            country,
            businessName,
            firstName,
            lastName,
            custPhone,
            customerEmail,
            customerType,
        } = req.body;

        if (!buildingId || lat === undefined || lon === undefined) {
            return res.status(400).json({
                success: false,
                error: 'Missing required fields: buildingId, lat, lon',
            });
        }

        const extraAttrs = {};
        if (lgaName !== undefined)     extraAttrs.lga_name     = lgaName;
        if (lgaCode !== undefined)     extraAttrs.lga_code     = lgaCode;
        if (stateCode !== undefined)   extraAttrs.state_code   = stateCode;
        if (wardCode !== undefined)    extraAttrs.ward_code    = wardCode;
        if (wardName !== undefined)    extraAttrs.ward_name    = wardName;
        if (country !== undefined)     extraAttrs.country      = country;
        if (businessName !== undefined) extraAttrs.business_name = businessName;
        if (firstName !== undefined)   extraAttrs.first_name   = firstName;
        if (lastName !== undefined)    extraAttrs.last_name    = lastName;
        if (custPhone !== undefined)   extraAttrs.cust_phone   = custPhone;
        if (customerEmail !== undefined) extraAttrs.customer_email = customerEmail;
        if (customerType !== undefined) extraAttrs.customer_type  = customerType;

        const geoUpdate = {};
        if (lgaName)   geoUpdate.lgaName   = lgaName;
        if (lgaCode)   geoUpdate.lgaCode   = lgaCode;
        if (stateCode) geoUpdate.stateCode = stateCode;
        if (wardCode)  geoUpdate.wardCode  = wardCode;
        if (wardName)  geoUpdate.wardName  = wardName;
        if (country)   geoUpdate.country   = country;

        if (Object.keys(geoUpdate).length > 0) {
            await CustomerData.findOneAndUpdate(
                { buildingId },
                { $set: geoUpdate },
                { new: true }
            );
            console.log('[Sync] MongoDB CustomerData geo fields updated for', buildingId);
        }

        const result = await upsertArcGISCustomer({
            buildingId,
            flatNo: flatNo || null,
            lat: parseFloat(lat),
            lon: parseFloat(lon),
            extraAttrs,
        });

        console.log('[Sync] ArcGIS upsert result:', result);
        res.json({
            success: true,
            message: `ArcGIS Customer Layer ${result.action} successfully`,
            arcgis: result,
        });
    } catch (error) {
        console.error('[Sync] customer-synchronize error:', error.message);
        res.status(500).json({
            success: false,
            error: 'Failed to synchronize customer to ArcGIS',
            message: error.message,
        });
    }
}
// /api/v1 prefixed alias — delegates to shared handler
app.post('/api/v1/customer/synchronize', (req, res) => customerSynchronizeHandler(req, res));

/**
 * POST /api/v1/customer/triggerGeoBackfill
 *
 * Backfill geographic fields for all CustomerData records that are missing
 * lgaName/lgaCode/stateCode/wardCode/wardName by querying the ArcGIS
 * Footprint Layer for each buildingId and writing the result back to both
 * MongoDB and the ArcGIS Customer Layer.
 *
 * This is a one-time / on-demand operation. It processes records in batches
 * to avoid overwhelming the ArcGIS service.
 */
const ARCGIS_FOOTPRINT_URL =
    'https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Nigeria_Building_Footprints/FeatureServer/0';

app.post('/api/v1/customer/triggerGeoBackfill', async (req, res) => {
    console.log('\n========== POST /api/v1/customer/triggerGeoBackfill ==========');
    // Respond immediately so the caller is not blocked
    res.json({ success: true, message: 'Geo backfill started in background. Check server logs for progress.' });

    // Run asynchronously
    (async () => {
        try {
            const customers = await CustomerData.find({
                $or: [
                    { lgaName: null },
                    { lgaName: { $exists: false } },
                ]
            }).select('buildingId').lean();

            console.log(`[GeoBackfill] ${customers.length} customers need geo enrichment`);
            let processed = 0, succeeded = 0, failed = 0;

            for (const cust of customers) {
                try {
                    const params = new URLSearchParams({
                        where: `building_id='${cust.buildingId.replace(/'/g, "''")}'`,
                        outFields: 'lga_name,lga_code,state_code,ward_code,ward_name,country,Lat,Long',
                        returnGeometry: 'false',
                        resultRecordCount: '1',
                        f: 'json',
                    });
                    const qRes = await fetch(`${ARCGIS_FOOTPRINT_URL}/query`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: params.toString(),
                    });
                    const qData = await qRes.json();
                    const feat = qData.features?.[0]?.attributes;
                    if (!feat) { failed++; continue; }

                    const geoUpdate = {
                        lgaName:   feat.lga_name   || null,
                        lgaCode:   feat.lga_code   || null,
                        stateCode: feat.state_code || null,
                        wardCode:  feat.ward_code  || null,
                        wardName:  feat.ward_name  || null,
                        country:   feat.country    || null,
                    };
                    await CustomerData.findOneAndUpdate(
                        { buildingId: cust.buildingId },
                        { $set: geoUpdate }
                    );
                    succeeded++;
                } catch (e) {
                    console.error(`[GeoBackfill] Error for ${cust.buildingId}:`, e.message);
                    failed++;
                }
                processed++;
                if (processed % 50 === 0) {
                    console.log(`[GeoBackfill] Progress: ${processed}/${customers.length} (ok=${succeeded} fail=${failed})`);
                    // Brief pause to avoid rate-limiting
                    await new Promise(r => setTimeout(r, 500));
                }
            }
            console.log(`[GeoBackfill] Complete: ${succeeded} updated, ${failed} failed out of ${customers.length}`);
        } catch (err) {
            console.error('[GeoBackfill] Fatal error:', err.message);
        }
    })();
});

// Alias without /api/v1 prefix for triggerGeoBackfill
app.post('/customer/triggerGeoBackfill', (req, res) => {
    // Delegate to the /api/v1 handler by re-routing
    req.url = '/api/v1/customer/triggerGeoBackfill';
    app._router.handle(req, res, () => {});
});

app.listen(3003, function () {
    console.log("server running on PORT 3003");
});

// ============================================================================
// GLOBAL ERROR HANDLER
// ============================================================================
app.use((err, req, res, next) => {
    console.error('❌ Unhandled error:', err);
    const statusCode = err.statusCode || err.status || 500;
    res.status(statusCode).json({
        success: false,
        error: err.message || 'Internal server error',
        details: process.env.NODE_ENV === 'production' ? 'An error occurred' : err.stack
    });
});

// 404 Handler
app.use((req, res) => {
    res.status(404).json({ success: false, error: 'Route not found', path: req.path });
});
