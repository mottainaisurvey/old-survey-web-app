import mongoose from 'mongoose';

const zohoTokenSchema = new mongoose.Schema({
    access_token: {
        type: String,
        required: true
    },
    createdAt: { 
        type: Date, 
        default: Date.now, 
        expires: 3000 // 50 minutes in seconds
    }
}, {
    timestamps: true
});

const ZohoToken = mongoose.model('ZohoToken', zohoTokenSchema);

export default ZohoToken;

