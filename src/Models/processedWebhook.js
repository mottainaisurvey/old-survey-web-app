import mongoose from "mongoose";

const ProcessedWebhookSchema = new mongoose.Schema({
    provider: {
        type: String,
        required: true,
        enum: ['paystack', 'survey123']
    },
    eventId: {
        type: String,
        required: true
    },
    eventType: {
        type: String
    },
    processedAt: {
        type: Date,
        default: Date.now
    },
    payload: {
        type: mongoose.Schema.Types.Mixed
    }
});

// Compound index for efficient duplicate checking
ProcessedWebhookSchema.index({ provider: 1, eventId: 1 }, { unique: true });

// TTL index to automatically delete old records after 30 days
ProcessedWebhookSchema.index({ processedAt: 1 }, { expireAfterSeconds: 2592000 });

const ProcessedWebhook = mongoose.model("ProcessedWebhook", ProcessedWebhookSchema);

export default ProcessedWebhook;
