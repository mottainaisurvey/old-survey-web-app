import User from '../Models/user.js';
import MonthlyBillData from "../Models/monthlyBillData.js";
import { createMonthlyInvoice } from "./invoice.ng.js";
import { sendInvoiceEmailMonthly } from './email.js';
import { sendSmsMonthly } from './sms.js';

export async function saveData(formData) {
    try {
        const data = await MonthlyBillData.create(formData);
        return data;
    } catch (err) {
        throw err;
    }
}

export const createMonthlyBillCronJob = async () => {
    try {
        const users = await User.find({ monthlyBilling: true });
        await Promise.all(users.map(async user => {
            const data = await MonthlyBillData.find({ status: false, userId: user._id });
            if (data.length > 0) {
                const items = data.map(d => {
                    return {
                        name: d.nameBin,
                        quantity: d.quantity,
                        amount: d.amount
                    }
                });
                try {
                    console.log(data)
                    console.log(items)
                    console.log(user)


                    const invoice = await createMonthlyInvoice({
                        ...user._doc,
                        phone_number: user._doc.phone
                    }, items, data[0].buildingId, data[0].splitCode);
                    sendInvoiceEmailMonthly(data[0], user, invoice, items);
                    sendSmsMonthly(data[0], user, invoice, items);
                    await MonthlyBillData.updateMany({ status: false, userId: user._id }, { status: true });
                } catch (err) {
                    console.error(err);
                }
            }
        }));
    } catch (err) {
        console.error(err);
    }
}