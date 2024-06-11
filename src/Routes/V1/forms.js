import express from 'express';
import catchAsync from '../../utils/cacheAsync.js';
import Form from '../../Models/form.js';
import validate from '../../Middlewares/Validate.js';
import { formAssignUserSchema, formSchema } from '../../Validation/form.js';
import checkAuth from '../../Middlewares/AuthUser.js';
import User from '../../Models/user.js';
import transfomUser from '../../Transformers/userTransformer.js';
import FormSubmission from '../../Models/formSubmission.js';
const formsRouter = express.Router();

formsRouter.get('/', checkAuth("admin"), catchAsync(async (req, res) => {
    let forms = await Form.find({});
    forms = await Promise.all(forms.map(async (form) => {
        return {
            ...form._doc,
            AssignedUsers: await User.find({ _id: { $in: form.AssignedUsers } })
        }
    }));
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

formsRouter.get('/:id', checkAuth("user", 'admin'), catchAsync(async (req, res) => {
    const id = req.params.id;
    const form = await Form.findOne({ _id: id });
    if (req.user.role !== "admin" && !form.AssignedUsers.includes(req.user.id)) {
        return res.status(403).send({
            error: 'You are not authorized to view this form'
        });
    }
    if (form.length === 0) {
        return res.status(404).send({
            error: 'Form not found'
        });
    }
    const users = await User.find({ _id: { $in: form.AssignedUsers } });
    form.AssignedUsers = users.map(user => { return transfomUser(user) });
    console.log(form)
    res.send({
        form: form,
        message: 'Forms fetched successfully'
    });
}))

formsRouter.post('/', validate(formSchema), checkAuth("admin"), catchAsync(async (req, res) => {
    const formData = req.body;
    const form = new Form(formData);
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
    res.status(201).send(updatedForm);

}))

formsRouter.put('/:id', checkAuth("admin"), catchAsync(async (req, res) => {
    const id = req.params.id;
    const form = await Form.findById(id);
    if (!form) {
        return res.status(404).send({ error: 'Form not found' });
    }
    const { Link, Name } = req.body;

    if (!Link || !Name) {
        return res.status(400).send({ error: 'All fields are required' });
    }

    await Form.updateOne({ _id: id }, { Link, Name });
    const formUpdated = await Form.findById(id);

    res.status(200).send({ message: 'Form updated successfully', form: formUpdated });
}));



export default formsRouter;