import express from "express";
import bodyParser from "body-parser";
import cors from "cors";
import { createInvoice, getBinType, getPrice } from "./src/utils/invoice.ng.js";
import { sendInvoiceSMS, sendSmsNotificationMonthly } from "./src/utils/sms.js";
import { sendInvoiceEmail, sendNotificationMonthly } from "./src/utils/email.js";
import { createInvoiceZohoBooks, payInvoiceAmount } from "./src/utils/zohoBooks.js";
import { exec } from "child_process";
import router from "./src/Routes/V1/route.js";
import mongoose from "mongoose";
import path from "path";
import User from "./src/Models/user.js";
import { createMonthlyBillCronJob, saveData } from "./src/utils/monthlyBilling.js";
import cron from "node-cron";
import MonthlyBillData from "./src/Models/monthlyBillData.js";
import CustomerData from "./src/Models/customerData.js";
import FormSubmission from "./src/Models/formSubmission.js";
import { getPaymentLinks } from "./src/utils/patmentLinkHelper.js";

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

app.use(bodyParser.json());
app.use("*", cors({
  origin: "*",
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  credentials: true
}));

//static files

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

app.use('/', router);
app.use('/api/v1', router);
app.use(express.static('/var/www/upwork.kowope.xyz/public'));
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
    res.send("").status(200);
});

/**
 * This is the main route for the survey
 * It receives the survey data and creates an invoice
 */

app.post("/survey/:splitCodeResidential/:splitCodeCommercial", async (req, res) => {
    console.log("=== SURVEY ENDPOINT HIT ===");
    console.log("Request body keys:", Object.keys(req.body));
    
    try {
        const data = req.body;
        const formData = data.feature.attributes;
        console.log("Form data keys:", Object.keys(formData));
        
        const splitCodeResidential = req.params.splitCodeResidential;
        const splitCodeCommercial = req.params.splitCodeCommercial;
        
        let splitCode = '';
        if (formData.customer_type === "residential") {
            splitCode = splitCodeResidential;
        } else {
            splitCode = splitCodeCommercial;
        }

        const userInfo = {
            fullName: formData.full_name,
            email: formData?.field_50?.toLowerCase().trim() || "billing@mottainai.africa",
            phone_number: formData.phone_number,
        };
        
        let quickbookInvoice = null;
        let invoice = null;
        
        try {
            quickbookInvoice = await createInvoiceZohoBooks(userInfo, formData);
        } catch (err) {
            console.error("Zoho invoice creation failed (continuing anyway):", err.message);
        }

        const customer = await CustomerData.findOneAndUpdate(
            { buildingId: formData.building_id },
            {
                fullName: userInfo.fullName,
                email: userInfo.email,
                phone: userInfo.phone_number,
                buildingId: formData.building_id,
            },
            { upsert: true, new: true }
        );

        try {
            invoice = await createInvoice(userInfo, formData, splitCode);
        } catch (err) {
            console.error("Paystack invoice creation failed (continuing anyway):", err.message);
        }

        let monthlyBillRecord = null;
        try {
            monthlyBillRecord = await saveData({
                userId: customer?._id || "66212f85df2188147c7a81d7",
                splitCode: splitCode,
                amount: getPrice(formData),
                quantity: formData.bin_qty_per_pickup * 1,
                nameBin: getBinType(formData),
                buildingId: formData.building_id,
                quickbookInvoices: quickbookInvoice?.invoice?.invoice_id,
                transcationId: invoice?.id,
                isMonthly: false,
            });
            console.log("✅ MonthlyBillData saved:", monthlyBillRecord._id);
        } catch (err) {
            console.error("❌ CRITICAL: Failed to save MonthlyBillData:", err);
            return res.status(500).json({
                success: false,
                error: "Failed to save pickup billing data",
                message: err.message,
                buildingId: formData.building_id
            });
        }

        try {
            if (invoice) {
                sendInvoiceEmail(formData, userInfo, invoice);
                sendInvoiceSMS(formData, userInfo, invoice);
            }
        } catch (err) {
            console.error("Email/SMS sending failed (continuing anyway):", err.message);
        }

        console.log("Attempting to save pickup record...");
        let formSubmissionRecord = null;
        try {
            const pickupData = {
                formId: formData.objectid || formData.globalid || "unknown",
                supervisorId: formData.supervisor_id || formData.field_worker_id || "unknown",
                firstPhoto: formData.photo_before || formData.first_photo || "",
                customerType: formData.customer_type || "unknown",
                binType: getBinType(formData),
                wheelieBinType: formData.wheelie_bin_type || "",
                wheeliePriceCustom: formData.wheelie_price_custom || "",
                binQuantity: formData.bin_qty_per_pickup || 0,
                buildingId: formData.building_id || "unknown",
                pickUpDate: formData.pickup_date || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
                secondPhoto: formData.photo_after || formData.second_photo || "",
                incidentReport: formData.incident_report || "",
                userId: customer?._id || "66212f85df2188147c7a81d7",
            };
            console.log("Pickup data to save:", JSON.stringify(pickupData, null, 2));
            formSubmissionRecord = await FormSubmission.create(pickupData);
            console.log("✅ Pickup record saved to database:", formSubmissionRecord._id);
        } catch (err) {
            console.error("❌ Error saving pickup record:", err);
        }

        return res.status(200).json({
            success: true,
            message: "Pickup submitted successfully",
            data: {
                buildingId: formData.building_id,
                billRecordId: monthlyBillRecord?._id,
                formSubmissionId: formSubmissionRecord?._id,
                invoiceId: invoice?.id,
                zohoInvoiceId: quickbookInvoice?.invoice?.invoice_id,
                timestamp: new Date().toISOString()
            }
        });

    } catch (err) {
        console.error("❌ CRITICAL ERROR in survey endpoint:", err);
        return res.status(500).json({
            success: false,
            error: "Internal server error",
            message: err.message
        });
    }
});
