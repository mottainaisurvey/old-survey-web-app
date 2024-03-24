import express, { query } from "express";
import bodyParser from "body-parser";
import cors from "cors";
import axios from "axios";
import queryString from "query-string";
import moment from "moment";
import fs from "fs";
import https from "https";

const app = express();
app.use(bodyParser.json());
app.use(cors());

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
const getClient = async (userInfo) => {
    try {
        const url = "https://api.invoice.ng/v1/client/all";
        const token = await getInvoiceToken();
        const headers = {
            Authorization: `Bearer ${token}`,
        };
        const response = await axios.get(url, { headers });
        const clients = response.data.data;
        const client = clients.find((c) => c.email === userInfo.email);
        if (client) {
            return client;
        }
        return await createClient(userInfo);

    } catch (error) {
        console.log(error.response.data);
        return null;
    }
};

const getInvoiceToken = async () => {
    try {
        const url = "https://api.invoice.ng/v1/authenticate";
        const accessKey = "08e4078aa0f088273bd7f1c006fbf742";
        const data = {
            api_key: accessKey,
        };
        const headers = {
            "Content-Type": "application/x-www-form-urlencoded",
        };
        const response = await axios.post(url, queryString.stringify(data), {
            headers,
        });

        return response.data.token;
    } catch (error) {
        console.log(error.response.data);
        return null;
    }
};

const createClient = async (userInfo) => {
    try {
        const url = "https://api.invoice.ng/v1/client/add";
        const token = await getInvoiceToken();
        const headers = {
            Authorization: `Bearer ${token}`,
        };
        const data = {
            names: userInfo.fullName,
            email: userInfo.email,
        };
        const response = await axios.post(url, data, { headers });
        return response.data.data;
    } catch (error) {
        console.log(error.response.data);
        return null;
    }
};

const createInvoice = async (client, formData) => {
    try {
        const url = "https://api.invoice.ng/v1/invoice/add";
        const token = await getInvoiceToken();
        const headers = {
            Authorization: `Bearer ${token}`,
        };
        const data = {
            client: client.id,
            invoice_no: "INV-" + Math.floor(Math.random() * 1000000),
            description: "Waste Disposal Service",
            payment_status: "Not Paid",
            currency: "NGN",
            tax_rate: 0,
            issue_date: moment().format("YYYY-MM-DD"), // current date
            due_date: moment().add(2, "days").format("YYYY-MM-DD"), // 2 days from now
            note: "",
            items: [
                {
                    description: formData.bin_type,
                    quantity: formData.bin_qty_per_pickup,
                    rate: "1000",
                },
            ],
        };
        const response = await axios.post(url, data, { headers });
        return response.data.data;
    } catch (error) {

        console.log(error.response.data);
        return null;
    }
};

app.post("/survey", async (req, res) => {
    try {
        const data = req.body;
        const formData = data.feature.attributes;
        const client = await getClient(data.userInfo);
        const invoice = await createInvoice(client, formData);
        console.log(client);
        res.send("").status(200);
    } catch (error) {

        console.log(error.response.data);
        res.send("").status(500);
    }
});

app.get("/", (req, res) => {
    console.log("first");
    res.send("Hello World");
});
// app.listen(3000, () => {
//     console.log("Server is running on Port 3000");
// });

https
    .createServer(
        {
            key: fs.readFileSync("server.key"),
            cert: fs.readFileSync("server.cert"),
        },
        app
    )
    .listen(3000, function () {
        console.log(
            "Example app listening on port 3000! Go to https://localhost:3000/"
        );
    });
