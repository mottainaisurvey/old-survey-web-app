import express from 'express';
import catchAsync from '../../utils/cacheAsync.js';
import Form from '../../Models/form.js';
import validate from '../../Middlewares/Validate.js';
import { formAssignUserSchema, formSchema } from '../../Validation/form.js';
import checkAuth from '../../Middlewares/AuthUser.js';
const formsRouter = express.Router();

formsRouter.get('/', checkAuth("admin"), catchAsync(async (req, res) => {
    const forms = await Form.find({});
    res.send({
        forms,
        message: 'Forms fetched successfully'
    });
}))

formsRouter.post('/', validate(formSchema), checkAuth("admin"), catchAsync(async (req, res) => {
    const form = new Form(req.body);
    res.status(201).send(await form.save());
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

formsRouter.delete('/assign/:id/:userID', validate(formAssignUserSchema), checkAuth("admin"), catchAsync(async (req, res) => {
    const { userIds } = [req.params.userID];
    const form = await Form.findById(req.params.id);
    if (!form) {
        return res.status(404).send('Form not found');
    }
    let usersAlreadyAssigned = form.AssignedUsers;

    userIds.forEach(id => {
        if (usersAlreadyAssigned.includes(id)) {
            usersAlreadyAssigned = usersAlreadyAssigned.filter(userId => userId !== id);
        }
    });

    const updatedForm = await Form.updateOne({ _id: req.params.id }, { AssignedUsers: usersAlreadyAssigned });
    res.send.status(201).send(updatedForm);

}))

export default formsRouter;