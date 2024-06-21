import nodemailer from "nodemailer";
import { getBinType, getPrice } from "./invoice.ng.js";
import numberToText from "number-to-text";
import 'number-to-text/converters/en-us.js'
import moment from "moment";
import { getCurrentMonthString } from "./date.js";

const sendEmail = async (email, subject, text) => {
    const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {
            user: "mottainairecycling21@gmail.com",
            pass: "izcq igit hyiz nxac",
        },
    });

    const mailOptions = {
        from: "MOTTAINAI RECYCLING",
        to: email,
        subject: subject,
        text: text,
    };

    try {
        const response = await transporter.sendMail(mailOptions);
    } catch (error) {
        console.error(error);
    }
};

const sendInvoiceEmail = (formData, user, invoice, total) => {

    const message = `🌟 Hello ${user.fullName}! 🌟\n
    Thank you for your commitment to a cleaner environment!\n
    Your recent bin pickups of ${numberToText.convertToText(formData.bin_qty_per_pickup)} ${getBinType(formData)} at building ID #${formData.building_id} are commendable. 🏢♻️\n
    Your total amount due is ${invoice.amount / 100} NGN with a unit price of ${getPrice(formData)}NGN . Payment is due by ${moment(invoice.due_date).format("YYYY-MM-DD")}.\n
    To continue supporting our cause and make payment easy, click here: https://paystack.com/pay/${invoice.request_code} \n
    Your contribution matters! Together, we're creating a greener future. Let's keep up the great work! 💚🌍\n
    
    
    Best regards,\n
    MOTTAINAI RECYCLING`;
    if (formData.email) {
        sendEmail(formData.email, "Invoice", message);
    }
    if (formData.field_50) {
        sendEmail(formData.field_50, "Invoice", message);
    }
    if (formData.email_operation) {
        sendEmail(formData.email_operation, "Invoice", message);
    }



};

const sendInvoiceEmailMonthly = (formData, user, invoice, items) => {
    const totalBins = items.reduce((acc, item) => acc + item.quantity, 0);
    const TypesOfBins = items.map(item => item.name).join(", ");
    const message = `🌟 Hello  ${user.fullName}! Thanks for your commitment! Recent pickups of ${numberToText.convertToText(totalBins)} ${TypesOfBins} at building #${formData.buildingId} are commendable.\n
    Total pickup: ${invoice.amount / 100} NGN. To be billed end of the ${moment().subtract(1, 'months').format("MMMM")}.\n
    Please pay up your outstanding: https://paystack.com/pay/${invoice.request_code}. To serve you better.\n
    Best regards,\n
    MOTTAINAI RECYCLING`

    if (user.email) {
        sendEmail(user.email, "Invoice", message);
    }
    sendEmail("billing@mottainai.africa", "Invoice", message);
    sendEmail("operations@mottainai.africa", "Invoice", message);
};

export { sendInvoiceEmail, sendInvoiceEmailMonthly, sendEmail };