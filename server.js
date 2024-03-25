import express from "express";
import bodyParser from "body-parser";
import cors from "cors";

import fs from "fs";
import https from "https";
import { createInvoice } from "./src/utils/invoice.ng.js";
import { sendInvoiceSMS } from "./src/utils/sms.js";
import { sendInvoiceEmail } from "./src/utils/email.js";

const app = express();
app.use(bodyParser.json());
app.use(cors());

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

app.post("/survey", async (req, res) => {
    try {
        const data = req.body;
        const formData = data.feature.attributes;

        const invoice = await createInvoice(data.userInfo, formData);
        sendInvoiceSMS(formData, data.userInfo, invoice);
        sendInvoiceEmail(formData, data.userInfo, invoice);

        res.status(200).send("");
    } catch (error) {
        console.log(error.response.data);
        res.status(500).send("");
    }
});

/**
 * This route is used to check the health of the server
 * It returns a simple "OK" message
 */
app.get("/health", (req, res) => {
    res.send("OK");
});

/**
 * the https server is created using the server.key and server.cert files
 */
https
    .createServer(
        {
            key: fs.readFileSync("server.key"),
            cert: fs.readFileSync("server.cert"),
        },
        app
    )
    .listen(3000, function () {
        console.log("server running on PORT 3000");
    });
