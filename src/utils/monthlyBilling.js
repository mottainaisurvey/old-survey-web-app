import User from '../Models/user.js';
import MonthlyBillData from "../Models/monthlyBillData.js";
import { createMonthlyInvoice } from "./invoice.ng.js";
import { sendInvoiceEmailMonthly } from './email.js';
import { sendSmsMonthly } from './sms.js';
import { createMonthlyInvoiceZoho } from './zohoBooks.js';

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
        const users = await User.find();
        await Promise.all(users.map(async user => {
            const data = await MonthlyBillData.find({ status: false, userId: user._id, isMonthly: true });
            if (data.length > 0) {
                const items = data.map(d => {
                    return {
                        name: d.nameBin,
                        quantity: d.quantity,
                        amount: d.amount * 100 
                    }
                });
                try {
                    console.log(user._doc)
                    console.log("sdjhasjkds")

                    const invoice = await createMonthlyInvoice({
                        ...user._doc,
                        phone_number: user._doc.phone
                    }, items, data[0].buildingId, data[0].splitCode);
                    const zohoInvoice = await createMonthlyInvoiceZoho(
                        {...user._doc},
                        items,
                        data[0]
                    )
                    console.log(zohoInvoice)
                    sendInvoiceEmailMonthly(data[0], user, invoice, items);
                    sendSmsMonthly(data[0], user, invoice, items);
                    await MonthlyBillData.updateMany({ status: false, userId: user._id, isMonthly: true }, { status: true, transcationId: invoice.id });
                } catch (err) {
                    console.error(err);
                }
            }
        }));
    } catch (err) {
        console.error(err);
    }
}