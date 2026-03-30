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
    // ── ArcGIS & Geographic Enrichment Fields (added for geo-backfill) ──────
    arcgisBuildingId: {
        type: String,
        default: null
    },
    lgaName: {
        type: String,
        default: null
    },
    lgaCode: {
        type: String,
        default: null
    },
    stateCode: {
        type: String,
        default: null
    },
    country: {
        type: String,
        default: null
    },
    wardCode: {
        type: String,
        default: null
    },
    wardName: {
        type: String,
        default: null
    },
},
    {
        timestamps: true
    }
);

const CustomerData = mongoose.model('CustomerData', customerDataSchema);

export default CustomerData;