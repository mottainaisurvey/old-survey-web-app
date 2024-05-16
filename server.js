import express from "express";
import bodyParser from "body-parser";
import cors from "cors";

import fs from "fs";
import https from "https";
import { createInvoice } from "./src/utils/invoice.ng.js";
import { sendInvoiceSMS } from "./src/utils/sms.js";
import { sendInvoiceEmail } from "./src/utils/email.js";
import { exec } from "child_process";
import router from "./src/Routes/V1/route.js";
import mongoose from "mongoose";
import path from "path";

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

app.use('/', router);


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
        email: formData.email || formData.field_50,
        phone_number: formData.phone_number,
    };

    const invoice = await createInvoice(userInfo, formData, splitCode);
    res.status(200).send("");
    sendInvoiceEmail(formData, userInfo, invoice);
    sendInvoiceSMS(formData, userInfo, invoice);
});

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

/**
 * This route will kill the server
 *
 */
// app.get("/kill", (req, res) => {
//     if (req.query.password === "shams") {
//         process.exit();
//     }
// });

app.listen(3000, function () {
    console.log("server running on PORT 3000");
});

/**
 * the https server is created using the server.key and server.cert files
 */
// https
//     .createServer(
//         {
//             key: fs.readFileSync("server.key"),
//             cert: fs.readFileSync("server.cert"),
//         },
//         app
//     )
//     .listen(3000, function () {
//         console.log("server running on PORT 3000");
//     });
