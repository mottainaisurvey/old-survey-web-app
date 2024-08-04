import axios from "axios";
import moment from "moment";
import numberToText from "number-to-text";
import 'number-to-text/converters/en-us.js'
import { getCurrentMonthString } from "./date.js";
import { getBinType } from "./invoice.ng.js";
import { createPaymentLink } from "./patmentLinkHelper.js";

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

const sendInvoiceSMS = async(formData, user, invoice) => {
    let mobileNumber = formData.phone_number;
    if (mobileNumber.startsWith("0") && mobileNumber.length <= 11) {
        mobileNumber = `+234${mobileNumber.slice(1)}`
    }
    const Link = `https://paystack.com/pay/${invoice.request_code}`;
    const shortLink = await createPaymentLink(Link);

    const message = `Hello ${user.fullName}! Thanks for your commitment! Recent pickups of ${numberToText.convertToText(formData.bin_qty_per_pickup)} ${getBinType(formData)} at building #${formData.building_id} are commendable. Total due: ${invoice.amount / 100}. Payment due by ${moment(invoice.due_date).format("YYYY-MM-DD")}. To pay: ${shortLink} .Let's keep up the great work!`;
    sendSmsToMobile(mobileNumber, message);
};


const sendSmsMonthly = async(formData, user, invoice, items) => {
    const totalBins = items.reduce((acc, item) => acc + item.quantity, 0);
    const TypesOfBins = items.map(item => item.name).join(", ");
    const Link = `https://paystack.com/pay/${invoice.request_code}`;
    const shortLink = await createPaymentLink(Link);
    const message = `Hello ${user.fullName}! Thanks for your commitment! Recent pickups of ${numberToText.convertToText(totalBins)} ${TypesOfBins} at building #${formData.buildingId} are commendable.
    Total pickup: ${invoice.amount / 100} NGN. To be billed end of the ${moment().subtract(1, 'months').format("MMMM")}.
    Please pay up your outstanding: ${shortLink} . To serve you better.`;
    sendSmsToMobile(user.phone, message);
}


const sendSmsNotificationMonthly = (formData, user, unitprice) => {

    const message = `Hello ${user.fullName}! Thanks for your commitment! Recent pickups of ${numberToText.convertToText(formData.bin_qty_per_pickup)} ${getBinType(formData)} at building #${formData.building_id} are commendable. 
    Total due: ${formData.bin_qty_per_pickup * unitprice}.
    we will be sending you an invoice at the end of the month.
    Let's keep up the great work!`;
    sendSmsToMobile(user.phone, message);

}
export { sendInvoiceSMS, sendSmsToMobile, sendSmsMonthly, sendSmsNotificationMonthly };
