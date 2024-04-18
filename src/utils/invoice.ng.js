import axios from "axios";
import queryString from "query-string";
import moment from "moment";

const getClient = async (userInfo) => {
    try {
        let url = `https://api.paystack.co/customer/${userInfo.email}`;
        const token = getInvoiceToken();
        const headers = {
            Authorization: `Bearer ${token}`,
        };
        const response = await axios.get(url, { headers });
        if (response.status === 200) {
            return response.data.data;
        }
        return null;
    } catch (error) {
        console.log(error.response.data);
        return null;
    }
};

const getInvoiceToken = () => {
    return "PAYSTACK_KEY2_REDACTED"
};

const createClient = async (userInfo) => {
    try {
        const url = "https://api.paystack.co/customer";
        const token = getInvoiceToken();
        const headers = {
            Authorization: `Bearer ${token}`,
        };
        const data = {
            first_name: userInfo.fullName.split(" ")[0] || userInfo.fullName,
            last_name: userInfo.fullName.split(" ")[1] || userInfo.fullName,
            email: userInfo.email,
            phone: userInfo.phone_number,
        };
        const response = await axios.post(url, data, { headers });
        return response.data.data;
    } catch (error) {
        console.log(error.response.data);
        return null;
    }
};

const createInvoice = async (user, formData, splitCode) => {
    try {
        const url = "https://api.paystack.co/paymentrequest";
        const token = getInvoiceToken();
        let client = await getClient(user);
        const perUnitPrice = getPrice(formData);
        if (!client) {
            client = await createClient(user);
        }
        console.log(client)
        const headers = {
            Authorization: `Bearer ${token}`,
        };

        let data = {
            description: "Waste Disposal Service",
            line_items: [
                { name: formData.bin_type, amount: perUnitPrice * 100, quantity: formData.bin_qty_per_pickup * 1 },
            ],
            customer: client.customer_code,
            send_notification: false,
            description: `Your Bulliding ID is #${formData.building_id}`,
            due_date: moment().add(2, "days").format("YYYY-MM-DD")
        }
        if (splitCode) {
            data = {
                ...data,
                split_code: splitCode
            }
        }

        const response = await axios.post(url, data, { headers });
        return response.data.data;
    } catch (error) {
        console.log(error.response.data);
        return null;
    }
};

const getPrice = (formData) => {
    switch (formData.bin_type) {
        case "240 LITRE WHEELIE BIN":
            if (formData.if_wheelie_bin_is_it === "Residential") {
                return 2500;
            } else if (formData.if_wheelie_bin_is_it === "Commercial") {
                return 7500;
            } else if (formData.if_wheelie_bin_is_it === "Restaurant") {
                return 4500;
            } else if (formData.if_wheelie_bin_is_it === "Hotel") {
                return 4500;
            } else {
                return 2500;
            }
        case "MAMMOTH (1100 LITRE)":
            return 35000;

        case "6CBM SKIP BIN":
            return 10000;
        case "10 CBM SKIP BIN":
            return 150000;
        case "10 CBM OPEN TRUCK_":
            return 150000;
        case "27 CBM HOOK LIFT BIN_":
            return 200000;
        case "DINO BIN":
            return 270000;
        case "27 CBM COMPACTOR_":
            return 380000;
        default:
            return 2500;
    }
};

export { createInvoice, getPrice };
