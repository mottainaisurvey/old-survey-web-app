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
    // return "PAYSTACK_KEY2_REDACTED" 
    // return "PAYSTACK_TEST_KEY_REDACTED"


    //new test key PAYSTACK_TEST_KEY2_REDACTED
    return 'PAYSTACK_SECRET_KEY_REDACTED'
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
        console.log(splitCode)
        console.log(formData)
        const url = "https://api.paystack.co/paymentrequest";
        const token = getInvoiceToken();
        let client = await getClient(user);

        const perUnitPrice = getPrice(formData);


        if (!client) {
            client = await createClient(user);
        }
        console.log("--------------------------client paystack----------------------")
        console.log(client)

        const headers = {
            Authorization: `Bearer ${token}`,
        };

        let data = {
            description: "Waste Disposal Service",
            line_items: [
                { name: getBinType(formData), amount: perUnitPrice * 100, quantity: formData.bin_qty_per_pickup * 1 },
            ],
            tax: [
                {
                    name: "VAT",
                    amount: ((perUnitPrice * formData.bin_qty_per_pickup) * 0.075) * 100
                }
            ],
            customer: client.customer_code,
            send_notification: false,
            description: `Your Bulliding ID is #${formData.building_id}`,
            due_date: moment().add(2, "days").format("YYYY-MM-DD")
        }
        console.log('--------------------data--------------------')
        console.log(data)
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


const createMonthlyInvoice = async (user, items, building_id, splitCode) => {
    try {
        const url = "https://api.paystack.co/paymentrequest";
        const token = getInvoiceToken();
        let client = await getClient(user);
        if (!client) {
            client = await createClient(user);
        }
        const headers = {
            Authorization: `Bearer ${token}`,
        };

        const totalAmount = items.reduce((acc, item) => {
            return acc + item.amount * item.quantity;
        }, 0)
        const totalVatTax = totalAmount * 0.075;
        console.log(totalAmount, "total amount")
        console.log(totalVatTax, "total vat tax")

        let data = {
            description: "Waste Disposal Service",
            line_items: items,
            tax: [
                {
                    name: "VAT",
                    amount: totalVatTax
                }
            ],
            customer: client.customer_code,
            send_notification: false,
            description: `Your Bulliding ID is #${building_id}`,
            due_date: moment().add(2, "days").format("YYYY-MM-DD")
        }
        if (splitCode) {
            data = {
                ...data,
                split_code: splitCode
            }
        }

        const response = await axios.post(url, data, { headers });
        console.log(response.data)
        return response.data.data;
    } catch (error) {
        console.log(error.response.data || error.response);
        return null;
    }
}

const getPrice = (formData) => {
    if (formData.low_residential_price) {
        return formData.low_residential_price;
    }

    if (formData.medium_residential_price) {
        return formData.medium_residential_price;
    }

    if (formData.high_residential_price) {
        return formData.high_residential_price;
    }

    if (formData.wheelie_bin_price) {
        return formData.wheelie_bin_price;
    }

    if (formData._1100_litre_mammoth_price) {
        return formData._1100_litre_mammoth_price;
    }

    if (formData._6cbm_skip_bin_price) {
        return formData._6cbm_skip_bin_price;
    }

    if (formData._10_cbm_skip_bin_price) {
        return formData._10_cbm_skip_bin_price;
    }

    if (formData._18_cbm_dino_bin_price) {
        return formData._18_cbm_dino_bin_price;
    }

    if (formData._27_cbm_compactor_price) {
        return formData._27_cbm_compactor_price;
    }

    return 0;
};


const getBinType = (FormData) => {
    return FormData.bin_type || FormData.socio_class || "Recycling Bin";
}

export { createInvoice, getPrice, getBinType, createMonthlyInvoice };
