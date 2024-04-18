import express from 'express';
import validate from '../../Middlewares/Validate.js';
import formSubmissionSchema from '../../Validation/formSubmission.js';
import FormSubmission from '../../Models/formSubmission.js';
import checkAuth from '../../Middlewares/AuthUser.js';
import catchAsync from '../../utils/cacheAsync.js';
import { createInvoice } from '../../utils/invoice.ng.js';
import { sendInvoiceEmail } from '../../utils/email.js';
import { sendInvoiceSMS } from '../../utils/sms.js';
import transfomFormData from '../../Transformers/formData.js';
import Form from '../../Models/form.js';

const formsSubmissionRouter = express.Router();


formsSubmissionRouter.post('/', validate(formSubmissionSchema), checkAuth("user", 'admin'), catchAsync(async (req, res) => {
    const formSubmission = new FormSubmission({ ...req.body, userId: req.user.id });
    await formSubmission.save();
    const formData = transfomFormData(req.body);
    const form = await Form.findOne({ _id: formData.formId });
    let splitCode = "";
    if (formData.customer_type === "residential") {
        splitCode = form.ResidintaialSplitCode
    } else {
        splitCode = form.ComericalSplitCode;
    }
    const userInfo = {
        fullName: req.user.fullName,
        email: req.user.email,
        phone_number: req.user.phone,
    };
    
    formData.email = req.user.email;
    formData.phone_number = req.user.phone;
    const invoice = await createInvoice(userInfo, formData, splitCode);
    sendInvoiceEmail(formData, userInfo, invoice);
    sendInvoiceSMS(formData, userInfo, invoice);
    res.status(201).send({
        status: 'success',
        message: 'Form submitted successfully',
        form: formSubmission,
        invoice: invoice
    });
}));

formsSubmissionRouter.get('/:formId', checkAuth("user", 'admin'), catchAsync(async (req, res) => {
    const formId = req.params.formId;
    const formSubmission = await FormSubmission.findOne({ formId });
    if (!formSubmission) {
        return res.status(404).send({ error: 'Form not found' });
    }
    res.send({
        status: 'success',
        form: formSubmission
    });
}))




export default formsSubmissionRouter;