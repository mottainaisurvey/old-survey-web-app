import mongoose from "mongoose";

/**
 * Model to track failed Zoho invoice creation attempts
 * Allows manual retry and debugging
 */
const failedZohoInvoiceSchema = new mongoose.Schema({
    buildingId: {
        type: String,
        required: true,
        index: true
    },
    userInfo: {
        fullName: String,
        email: String,
        phone_number: String
    },
    formData: {
        type: mongoose.Schema.Types.Mixed,
        required: true
    },
    splitCode: String,
    paystackInvoiceId: String,
    monthlyBillDataId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'MonthlyBillData'
    },
    errorMessage: {
        type: String,
        required: true
    },
    errorDetails: mongoose.Schema.Types.Mixed,
    retryCount: {
        type: Number,
        default: 0
    },
    lastRetryAt: Date,
    status: {
        type: String,
        enum: ['pending', 'retrying', 'success', 'failed'],
        default: 'pending'
    },
    zohoInvoiceId: String, // Set when successfully retried
    createdAt: {
        type: Date,
        default: Date.now,
        index: true
    },
    resolvedAt: Date
}, {
    timestamps: true
});

// Index for querying pending failures
failedZohoInvoiceSchema.index({ status: 1, createdAt: -1 });

const FailedZohoInvoice = mongoose.model('FailedZohoInvoice', failedZohoInvoiceSchema);

export default FailedZohoInvoice;
