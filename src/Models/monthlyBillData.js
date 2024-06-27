import mongoose from "mongoose";

const MonthlyBillDataSchema = new mongoose.Schema({
   userId: {
       type: String,
       required: true
   },
    month: {
         type: String,
         required: true,
         default: new Date().getMonth()
    },
    status: {
        type: String,
        required: true,
        default: false
    },
    amount: {
        type: Number,
        required: true
    },
    quantity: {
        type: Number,
        required: true
    },
    nameBin: {
        type: String,
        required: true
    },
    splitCode: {
        type: String,
        required: true
    },
    buildingId: {
        type: String,
        required: true
    },
    quickbookInvoices: {
        type: String,
        default: "000",
        required: true
    },
    transcationId: {
        type: String,
        default: "000",
        required: true
    },
    isMonthly: {
        type: Boolean,
        required: true
    }

});

const MonthlyBillData = mongoose.model("MonthlyBillData", MonthlyBillDataSchema);

export default MonthlyBillData;