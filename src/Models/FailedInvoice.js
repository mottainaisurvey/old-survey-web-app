import mongoose from 'mongoose';

/**
 * FailedInvoice — persists monthly billing jobs that could not be completed
 * due to Paystack errors, missing customer data, or other transient failures.
 * These records can be retried manually or by a scheduled retry job.
 */
const failedInvoiceSchema = new mongoose.Schema({
    buildingId: { type: String, required: true },
    splitCode: { type: String },
    customerName: { type: String },
    customerEmail: { type: String },
    customerPhone: { type: String },
    billIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'MonthlyBillData' }],
    totalAmount: { type: Number },
    failureReason: { type: String, required: true },  // e.g. 'paystack_null', 'missing_email', 'exception'
    errorMessage: { type: String },
    retryCount: { type: Number, default: 0 },
    lastRetryAt: { type: Date },
    resolved: { type: Boolean, default: false },
    resolvedAt: { type: Date },
}, { timestamps: true });

const FailedInvoice = mongoose.model('FailedInvoice', failedInvoiceSchema);
export default FailedInvoice;
