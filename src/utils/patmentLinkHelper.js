import PaymentsLinks from "../Models/paymentsLinks.js";


export const createPaymentLink = async (paymentLink) => {
    try {
        const newPaymentLink = new PaymentsLinks({
            paymentLink: paymentLink
        });
        const link = await newPaymentLink.save();
        return 'https://upwork.kowope.xyz/payment/' + link._id;
    } catch (error) {
        throw error;
    }
}


export const getPaymentLinks = async (id) => {
    try {
        return await PaymentsLinks.find({ _id: id });
    } catch (error) {
        throw error;
    }
}