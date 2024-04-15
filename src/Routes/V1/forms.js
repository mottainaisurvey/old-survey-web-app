import express from 'express';
const formsRouter = express.Router();

formsRouter.get('/', (req, res) => {
    res.send('User Route');
})

export default formsRouter;