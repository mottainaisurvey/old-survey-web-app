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
app.use("*", cors());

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

/**
 * cron jobs to send monthly bills
 */
// createMonthlyBillCronJob();
// createMonthlyBillCronJob();

cron.schedule("0 0 1 * *", async () => {
    createMonthlyBillCronJob();
})


/**
 * This is a CORS preflight check
 * It is used to check if the server is willing to accept the request
 */
app.options("/survey", (req, res) => {
    headers = {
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
    const data = req.body;
    const formData = data.feature.attributes;
    const splitCodeResidential = req.params.splitCodeResidential;
    const splitCodeCommercial = req.params.splitCodeCommercial;
    let splitCode = '';
    if (formData.customer_type === "residential") {
        splitCode = splitCodeResidential
    } else {
        splitCode = splitCodeCommercial;
    }

    const userInfo = {
        fullName: formData.full_name,
        email: formData?.field_50.toLowerCase().trim() || "billing@mottainai.africa",
        phone_number: formData.phone_number,
    };
    const quickbookInvoice = await createInvoiceZohoBooks(userInfo, formData);

    const customer = await CustomerData.findOneAndUpdate({ buildingId: formData.building_id }, {
        fullName: userInfo.fullName,
        email: userInfo.email,
        phone: userInfo.phone_number,
        buildingId: formData.building_id,
    }, { upsert: true, new: true });

    const invoice = await createInvoice(userInfo, formData, splitCode);

    saveData({
        userId: customer?._id || "66212f85df2188147c7a81d7",//admin id
        splitCode: splitCode,
        amount: getPrice(formData),
        quantity: formData.bin_qty_per_pickup * 1,
        nameBin: getBinType(formData),
        buildingId: formData.building_id,
        quickbookInvoices: quickbookInvoice.invoice.invoice_id,
        transcationId: invoice.id,
        isMonthly: false,
    });

    sendInvoiceEmail(formData, userInfo, invoice);
    sendInvoiceSMS(formData, userInfo, invoice);

    res.status(200).send("");

});

/**
 * This is the main route for the survey
 * It receives the survey data and creates an invoice
 */

app.post("/survey/monthly/:splitCodeResidential/:splitCodeCommercial", async (req, res) => {
    const data = req.body;
    const formData = data.feature.attributes;
    const splitCodeResidential = req.params.splitCodeResidential;
    const splitCodeCommercial = req.params.splitCodeCommercial;
    let splitCode = '';

    if (formData.customer_type === "residential") {
        splitCode = splitCodeResidential
    } else {
        splitCode = splitCodeCommercial;
    }

    const userInfo = {
        fullName: formData.full_name,
        email: formData.field_50,
        phone_number: formData.phone_number,
    };

    const customer = await CustomerData.findOneAndUpdate({ buildingId: formData.building_id }, {
        fullName: userInfo.fullName,
        email: userInfo.email,
        phone: userInfo.phone_number,
    }, { upsert: true, new: true });

    // const invoice = await createInvoiceZohoBooks(userInfo, formData);
    saveData({
        userId: customer?._id || "66212f85df2188147c7a81d7",
        splitCode: splitCode,
        amount: getPrice(formData),
        quantity: formData.bin_qty_per_pickup * 1,
        nameBin: getBinType(formData),
        buildingId: formData.building_id,
        isMonthly: true,
    })

    sendSmsNotificationMonthly(formData, userInfo, getPrice(formData));
    sendNotificationMonthly(formData, userInfo, getPrice(formData));
    res.status(200).send("");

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



app.listen(3000, function () {
    console.log("server running on PORT 3000");
});

