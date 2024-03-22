import axios from "axios";
import queryString from "query-string";
import moment from "moment";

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
        return client;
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
        return response.data.data[0];
    } catch (error) {
        console.log(error.response.data);
        return null;
    }
};

const createInvoice = async (user, formData) => {
    try {
        const url = "https://api.invoice.ng/v1/invoice/add";
        const token = await getInvoiceToken();
        let client = await getClient(user);
        if (!client) {
            client = await createClient(user);
        }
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

export { createInvoice };
