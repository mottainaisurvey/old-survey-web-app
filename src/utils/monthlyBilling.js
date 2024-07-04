import User from '../Models/user.js';
import MonthlyBillData from "../Models/monthlyBillData.js";
import { createMonthlyInvoice } from "./invoice.ng.js";
import { sendInvoiceEmailMonthly } from './email.js';
import { sendSmsMonthly } from './sms.js';
import { createMonthlyInvoiceZoho } from './zohoBooks.js';
import moment from 'moment';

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
                const itemsPaystack = data.map(d => {
                    return {
                        name: `${d.nameBin} ${moment(d.createdAt).format('MMM Do YY')}` ,
                        quantity: d.quantity,
                        amount: d.amount * 100 
                    }
                });
                const itemsZohoBooks = data.map(d => {
                    return {
                        name: d.nameBin,
                        quantity: d.quantity,
                        amount: d.amount * 100 
                    }
                });
                const total = itemsPaystack.reduce((acc, item) => acc + item.amount * item.quantity, 0);
                try {
                    const invoice = await createMonthlyInvoice({
                        ...user._doc,
                        phone_number: user._doc.phone
                    }, itemsPaystack, data[0].buildingId, data[0].splitCode);
                     
                    const zohoInvoice = await createMonthlyInvoiceZoho(
                        {...user._doc},  
                        itemsZohoBooks,
                        data[0]
                    )
                    console.log(zohoInvoice)
                    sendInvoiceEmailMonthly(data[0], user, invoice, itemsZohoBooks, total);
                    sendSmsMonthly(data[0], user, invoice, itemsZohoBooks, total);
                    await MonthlyBillData.updateMany({ status: false, userId: user._id, isMonthly: true }, { status: true, transcationId: invoice.id, quickbookInvoices: zohoInvoice.invoice.invoice_id});
                } catch (err) {
                    console.error(err);
                }
            }
        }));
    } catch (err) {
        console.error(err);
    }
}