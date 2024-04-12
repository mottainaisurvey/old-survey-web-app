import axios from "axios";
import moment from "moment";
import numberToText from "number-to-text";
import 'number-to-text/converters/en-us.js'

const sendSmsToMobile = (mobile, message) => {
    const apiKey =
        "TLW8fey92j3yyTTobx5jyMlARQ7qcyBuvJ3uq0e1AfNSxad6arSZBCxgraB6hK";
    const url = "https://api.ng.termii.com/api/sms/send";
    const headers = {
        "Content-Type": "application/json",
    };

    const data = {
        to: mobile,
        from: "N-Alert",
        sms: message,
        type: "plain",
        channel: "dnd",
        api_key: apiKey,
    };
    axios
        .post(url, data, { headers: headers })
        .then((response) => {
            console.log(response.data);
        })
        .catch((error) => {
            console.error(error.response.data);
        });
};

const sendInvoiceSMS = (formData, user, invoice) => {
    let mobileNumber = formData.phone_number;
    if (mobileNumber.startsWith("0") && mobileNumber.length <= 11) {
        mobileNumber = `+234${mobileNumber.slice(1)}`
    }

    const message = `Hello ${user.fullName}! Thanks for your commitment! Recent pickups of ${numberToText.convertToText(formData.bin_qty_per_pickup)} ${formData.bin_type} at building #${formData.building_id} are commendable. Total due: ${invoice.amount / 100}. Payment due by ${moment(invoice.due_date).format("YYYY-MM-DD")}. To pay: https://paystack.com/pay/${invoice.request_code} .Let's keep up the great work!`;
    sendSmsToMobile(mobileNumber, message);
};

export { sendInvoiceSMS, sendSmsToMobile };
