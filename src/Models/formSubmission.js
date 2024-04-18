import mongoose from "mongoose";

const formSubmissionSchema = new mongoose.Schema({
    formId: {
        type: String,
        required: true
    },
    supervisorId: {
        type: String,
        required: true
    },
    firstPhoto: {
        type: String,
        required: true
    },
    customerType: {
        type: String,
        required: true
    },
    binType: {
        type: String,
        required: true
    },
    wheelieBinType: {
        type: String,
    },
    wheeliePriceCustom: {
        type: String,
    },
    binQuantity: {
        type: Number,
        required: true
    },
    buildingId: {
        type: String,
        required: true
    },
    pickUpDate: {
        type: String,
        required: true
    },
    secondPhoto: {
        type: String,
        required: true
    },
    incidentReport: {
        type: String,
    },
    userId: {
        type: String,
        required: true
    },
})

const FormSubmission = mongoose.model('FormSubmission', formSubmissionSchema);

export default FormSubmission;