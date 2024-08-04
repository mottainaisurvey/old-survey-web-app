import mongoose from "mongoose";

const paymentsLinksSchema = new mongoose.Schema({
    paymentLink: {
        type: String,
        required: true
    },
    status: {
        type: String,
        required: true,
        default: "active"
    },
},
    {
        timestamps: true
    }
);

const PaymentsLinks = mongoose.model("PaymentsLinks", paymentsLinksSchema);

export default PaymentsLinks;