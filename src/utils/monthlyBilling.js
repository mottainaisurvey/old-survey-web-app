import User from '../Models/user.js';
import MonthlyBillData from "../Models/monthlyBillData.js";
import { createMonthlyInvoice } from "./invoice.ng.js";
import { sendInvoiceEmailMonthly } from './email.js';
import { sendSmsMonthly } from './sms.js';
import { createMonthlyInvoiceZoho } from './zohoBooks.js';
import moment from 'moment';
import CustomerData from '../Models/customerData.js';

export async function saveData(formData) {
    try {
        const data = await MonthlyBillData.create(formData);
        console.log(data)
        return data;
    } catch (err) {
        throw err;
    }
}

export const createMonthlyBillCronJob = async () => {
    try {
        const customers = await CustomerData.find();
        const allBuildings = await CustomerData.find().distinct('buildingId');

        await Promise.all(allBuildings.map(async building => {
            const customer = await CustomerData.findOne({ buildingId: building });
            if (!customer) return;
            const allBills = await MonthlyBillData.find({ status: false, buildingId: customer.buildingId, isMonthly: true });
            const groupBySplitCodes = {}
            allBills.forEach(bill => {
                if (!groupBySplitCodes[bill.splitCode]) {
                    groupBySplitCodes[bill.splitCode] = [];
                }
                groupBySplitCodes[bill.splitCode].push(bill);
            });
            console.log("-------------------groupBySplitCodes--------------------")

            console.log(groupBySplitCodes)
            Object.entries(groupBySplitCodes).forEach(async ([splitCode, data]) => {
                const itemsPaystack = data.map(bill => {
                    return {
                        name: `${bill.nameBin} ${moment(bill.createdAt).format('MMM Do YY')}`,
                        quantity: bill.quantity,
                        amount: bill.amount * 100
                    }
                });
                const itemsZohoBooks = data.map(bill => {
                    return {
                        name: bill.nameBin,
                        quantity: bill.quantity,
                        amount: bill.amount * 100
                    }
                });
                const total = itemsPaystack.reduce((acc, item) => acc + item.amount * item.quantity, 0);
                try {
                    const invoice = await createMonthlyInvoice({
                        ...customer,
                        phone_number: customer.phone
                    }, itemsPaystack, data[0].buildingId, splitCode);

                    const zohoInvoice = await createMonthlyInvoiceZoho(
                        { ...customer._doc },
                        itemsZohoBooks,
                        data[0]
                    )
                    sendInvoiceEmailMonthly(data[0], customer, invoice, itemsZohoBooks, total);
                    sendSmsMonthly(data[0], customer, invoice, itemsZohoBooks, total);
                    // await MonthlyBillData.updateMany({ status: false, buildingId: building._id, splitCode }, { status: true, transcationId: invoice.id, quickbookInvoices: zohoInvoice.invoice.invoice_id });
                } catch (err) {
                    console.error(err);
                }
            })
        }));
    } catch (err) {
        console.error(err);
    }
}