import express from 'express';
import User from '../../Models/user.js';
import validate from '../../Middlewares/Validate.js';
import { userLoginSchema, userSchema } from '../../Validation/user.js';
import catchAsync from '../../utils/cacheAsync.js';
import bcrypt from 'bcrypt';
import { createJwtToken, verifyToken } from '../../utils/jwtToken.js';
import checkAuth from '../../Middlewares/AuthUser.js';
const userRouter = express.Router();

userRouter.get('/', checkAuth("admin"), async (req, res) => {
    let users = await User.find({});
    users = users.map(user => {
        return {
            id: user._id,
            email: user.email,
            fullName: user.fullName,
            phone: user.phone,
            role: user.role
        }
    })
    res.send({ users });
})

userRouter.post('/register', validate(userSchema), catchAsync(async (req, res) => {
    let { email } = req.body;
    let password = req.body.password;
    password = await bcrypt.hash(password, 10);
    const userExists = await User.findOne({ email });
    if (userExists) {
        return res.status(400).send({ error: 'User already exists' });
    }
    const user = new User({ ...req.body, password });
    await user.save();
    const token = createJwtToken(user);
    res.send({
        token,
        user: {
            id: user._id,
            email: user.email,
            fullName: user.fullName,
            phone: user.phone,
            role: user.role
        }
    });
}));

userRouter.get('/me', catchAsync(async (req, res) => {
    const token = req.headers.authorization;
    const user = verifyToken(token);
    if (!user) {
        return res.status(401).send({ error: 'Unauthorized' });
    }
    res.send({
        user: {
            id: user.id,
            email: user.email,
            fullName: user.fullName,
            phone: user.phone,
            role: user.role
        }
    });
}));

userRouter.post('/login', validate(userLoginSchema), catchAsync(async (req, res) => {
    const { email, password } = req.body;
    const user = await User.findOne({ email });
    if (!user) {
        return res.status(400).send({ error: 'Invalid email or password' });
    }
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
        return res.status(400).send({ error: 'Invalid email or password' });
    }
    const token = createJwtToken(user);
    res.status(200).send({
        token,
        user: {
            id: user._id,
            email: user.email,
            fullName: user.fullName,
            phone: user.phone,
            role: user.role
        }
    });
}));


export default userRouter;