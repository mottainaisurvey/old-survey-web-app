import express from 'express';
import validate from '../../Middlewares/Validate.js';
import formSubmissionSchema from '../../Validation/formSubmission.js';
import FormSubmission from '../../Models/formSubmission.js';
import checkAuth from '../../Middlewares/AuthUser.js';
import catchAsync from '../../utils/cacheAsync.js';

const formsSubmissionRouter = express.Router();


formsSubmissionRouter.post('/', validate(formSubmissionSchema), checkAuth("user", 'admin'), catchAsync(async (req, res) => {
    const formSubmission = new FormSubmission(req.body);
    await formSubmission.save();
    res.status(201).send({
        status: 'success',
        message: 'Form submitted successfully',
        form: formSubmission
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