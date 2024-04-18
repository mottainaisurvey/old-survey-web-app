import express from 'express';
import catchAsync from '../../utils/cacheAsync.js';
import Form from '../../Models/form.js';
import validate from '../../Middlewares/Validate.js';
import { formAssignUserSchema, formSchema } from '../../Validation/form.js';
import checkAuth from '../../Middlewares/AuthUser.js';
import User from '../../Models/user.js';
import transfomUser from '../../Transformers/userTransformer.js';
import FormSubmission from '../../Models/formSubmission.js';
import { createInvoice } from '../../utils/invoice.ng.js';
import { sendInvoiceEmail } from '../../utils/email.js';
import { sendInvoiceSMS } from '../../utils/sms.js';
const formsRouter = express.Router();

formsRouter.get('/', checkAuth("admin"), catchAsync(async (req, res) => {
    const forms = await Form.find({});
    res.send({
        forms,
        message: 'Forms fetched successfully'
    });
}))

formsRouter.get('/me', checkAuth("user", "admin"), catchAsync(async (req, res) => {
    let forms = await Form.find({});
    forms = forms.filter(form => form.AssignedUsers.includes(req.user.id));
    res.send({
        forms,
        message: 'Forms fetched successfully'
    });
}))

formsRouter.get('/:id', checkAuth("admin"), catchAsync(async (req, res) => {
    const id = req.params.id;
    const form = await Form.find({ _id: id });
    if (form.length === 0) {
        return res.status(404).send({
            error: 'Form not found'
        });
    }
    const users = await User.find({ _id: { $in: form[0].AssignedUsers } });
    form[0].AssignedUsers = users.map(user => { return transfomUser(user) });
    const formNew = form[0].toObject();
    const Submissions = await FormSubmission.find({ formId: id })
    formNew.Submissions = Submissions;

    res.send({
        form: formNew,
        message: 'Forms fetched successfully'
    });
}))

formsRouter.post('/', validate(formSchema), checkAuth("admin"), catchAsync(async (req, res) => {
    const form = new Form(req.body);
    const formData = req.body;
    res.status(201).send(await form.save());
}))

formsRouter.delete('/assign/:id/user/:userId', checkAuth("admin"), catchAsync(async (req, res) => {
    const { userId, id } = req.params;
    const form = await Form.findById(req.params.id);
    if (!form) {
        return res.status(404).send('Form not found');
    }
    let usersAlreadyAssigned = form.AssignedUsers;

    if (usersAlreadyAssigned.includes(userId)) {
        usersAlreadyAssigned = usersAlreadyAssigned.filter(id => id !== userId);
    }

    await Form.updateOne({ _id: req.params.id }, { AssignedUsers: usersAlreadyAssigned });
    const updatedForm = await Form.findById(req.params.id);
    const users = await User.find({ _id: { $in: updatedForm.AssignedUsers } });
    updatedForm.AssignedUsers = users.map(user => { return transfomUser(user) });
    res.status(201).send({
        form: updatedForm,
    });

}))

formsRouter.delete('/:id', checkAuth("admin"), catchAsync(async (req, res) => {
    const form = await Form.findById(req.params.id);
    if (!form) {
        return res.status(404).send('Form not found');
    }
    await Form.deleteOne({ _id: req.params.id });
    res.status(204).send({
        message: 'Form deleted successfully'
    });
}))


formsRouter.post('/assign/:id', validate(formAssignUserSchema), checkAuth("admin"), catchAsync(async (req, res) => {
    const { userIds } = req.body;
    const form = await Form.findById(req.params.id);
    if (!form) {
        return res.status(404).send('Form not found');
    }
    let usersAlreadyAssigned = form.AssignedUsers;

    userIds.forEach(id => {
        if (!usersAlreadyAssigned.includes(id)) {
            usersAlreadyAssigned.push(id);
        }
    });

    const updatedForm = await Form.updateOne({ _id: req.params.id }, { AssignedUsers: usersAlreadyAssigned });
    res.send.status(201).send(updatedForm);

}))



export default formsRouter;