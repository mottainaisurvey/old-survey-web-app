import mongoose from "mongoose";

const customerDataSchema = new mongoose.Schema({
    fullName: {
        type: String,
        required: true
    },
    email: {
        type: String,
        required: true
    },
    phone: {
        type: String,
        required: true
    },
    buildingId: {
        type: String,
        required: true
    },
},
    {
        timestamps: true
    }
);

const CustomerData = mongoose.model('CustomerData', customerDataSchema);

export default CustomerData;