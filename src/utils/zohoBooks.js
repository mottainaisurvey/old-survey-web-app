import axios from "axios";
import { getPrice } from "./invoice.ng.js";
import moment from "moment";
import ZohoToken from "../Models/zohoToken.js";

const baseUrl = "https://www.zohoapis.com/books/v3";

const getAccessToken = async () => {

    const existingToken = await ZohoToken.findOne();
    if (existingToken) {
        return existingToken;
    }
    const url = `https://accounts.zoho.com/oauth/v2/token`;
    const headers = {
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json",
    }

    const data = {
        "grant_type": "client_credentials",
        "client_id": '1000.5ID88NTRSOGZNY5UD9EVARPHMJYSXI',
        "client_secret": '1525e4e864c1cae58635a7e6213bd528dcfe88fd74',
        "scope": "ZohoBooks.fullaccess.all",
        'soid': 'ZohoBooks.854644244'
    }

    try {
        const response = await axios.post(url, data, { headers });
        ZohoToken.create({ access_token: response.data.access_token });
        return response.data;
    } catch (error) {
        console.log(error.response.data);
        return error.response.data;
    }

}

const getHeaders = async () => {
    const accessToken = await getAccessToken();
    const headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Authorization": `Bearer ${accessToken.access_token}`
    }

    return headers;

}


const findOrCreateCustomer = async (userInfo, formData) => {
    //find customer
    const url = `${baseUrl}/contacts?contact_name=${formData.building_id}`;
    const headers = await getHeaders();

    const data = {
        "contact_name": formData.building_id
    }

    try {
        const response = await axios.get(url, { headers });
        if (response.data.contacts.length > 0) {
            return response.data.contacts[0];
        } else {
            return await createCustomer(userInfo, formData);
        }
    } catch (error) {
        console.log(error.response.data, "customer finding error");
        return error.response.data;
    }
}


const createCustomer = async (userInfo, formData) => {
    const url = `${baseUrl}/contacts`;
    const headers = await getHeaders();

    const data = {
        "contact_name": formData.building_id,
        "email": userInfo.email,
        "mobile": userInfo.phone_number,
        "billing_address": {
            "city": "",
            "country": "Nigeria",
            "zip": ""
        }
    }

    console.log(data)

    try {
        const response = await axios.post(url, data, { headers });
        return response.data.contact;
    } catch (error) {
        console.log(error.response.data);
        console.log("customer creating error");

        return error.response.data;
    }
}

const updateCustomerEmailPhone = async (customerId, userInfo) => {
    const url = `${baseUrl}/contacts/${customerId}`;
    const headers = await getHeaders();

    const data =
    {
        contact_persons: [
            {
                "email": userInfo.email,
                "mobile": userInfo.phone_number,
                "phone": userInfo.phone_number
            }
        ]
    }

    try {
        const response = await axios.put(url, data, { headers });
        return response.data.contact;
    } catch (error) {
        console.log(error.response.data);
        console.log("customer updating error");

        return error.response.data;
    }
}

const createInvoiceZohoBooks = async (userInfo, formData) => {
    const url = `${baseUrl}/invoices`;
    const headers = await getHeaders();
    console.log(headers)
    const customer = await findOrCreateCustomer(userInfo, formData);
    console.log(customer)
    const data = {
        "customer_id": customer.contact_id,
        "line_items": [
            {
                "item_id": getItemId(formData.bin_type),
                "rate": getPrice(formData),
                "quantity": formData.bin_qty_per_pickup * 1,
                "tax_id": "5300119000000086190"
            }
        ],
        "due_date": moment().add("days", 2).format("YYYY-MM-DD"),
    }

    await updateCustomerEmailPhone(customer.contact_id, userInfo);

    try {
        const response = await axios.post(url, data, { headers });
        return response.data;
    } catch (error) {
        console.log(error.response.data, "invoice error");
        return error.response.data;
    }
}



const createMonthlyInvoiceZoho = async (userInfo, items, formData) => {
    try {
        const url = `${baseUrl}/invoices`;
        const headers = await getHeaders();

        const customer = await findOrCreateCustomer(userInfo, formData);
        const formatedItems = items.map((item) => {
            return {
                "item_id": getItemId(item.name),
                "rate": item.amount / 100,
                "quantity": item.quantity,
                "tax_id": "5300119000000086190"
            }
        })
        await updateCustomerEmailPhone(customer.contact_id, userInfo);


        const data = {
            "customer_id": customer.contact_id,
            "line_items": formatedItems,
            "due_date": moment().add("days", 2).format("YYYY-MM-DD"),
        }

        const response = await axios.post(url, data, { headers });
        return response.data;
    } catch (error) {
        console.log(error.response.data);
        return null;
    }
}
const getInvoiceById = async (invoiceId) => {
    const url = `${baseUrl}/invoices/${invoiceId}`;
    const headers = await getHeaders();

    try {
        const response = await axios.get(url, { headers });
        return response.data.invoice;
    } catch (error) {
        console.log(error.response.data);
        return error.response.data;
    }
}

const payInvoiceAmount = async (invoiceId) => {

    const invoice = await getInvoiceById(invoiceId);

    const url = `${baseUrl}/customerpayments`;

    const headers = await getHeaders();
    console.log(invoice);
    const data = {
        "customer_id": invoice.customer_id,
        "date": moment().format("YYYY-MM-DD"),
        "amount": invoice.total,
        "invoices": [
            {
                "invoice_id": invoiceId,
                "amount_applied": invoice.total
            }
        ],
        "payment_mode": "Credit Card"
    }
    try {
        const response = await axios.post(url, data, { headers });
        return response.data;
    } catch (error) {
        console.log(error.response.data);
        return error.response.data;
    }

}

const getItemId = (name) => {
    switch (name) {
        case "240 LITRE WHEELIE BIN":
            return "5300119000000244105"
        case "MAMMOTH (1100 LITRE)":
            return "5300119000000244114"
        case "6CBM SKIP BIN":
            return "5300119000000244123"
        case "10 CBM SKIP BIN":
            return "5300119000000244132"
        case "18 CBM DINO BIN_":
            return "5300119000000244149"
        case "27 CBM COMPACTOR_":
            return "5300119000000244158"
        default:
            return "5300119000000095001"
    }
}

export {
    createCustomer,
    createInvoiceZohoBooks,
    createMonthlyInvoiceZoho,
    payInvoiceAmount
}