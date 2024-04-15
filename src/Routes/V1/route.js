import express from 'express';
import healthRouter from './health.js';
import userRouter from './users.js';
import formsRouter from './forms.js';

const router = express.Router();


const defaultRoutes = [
    {
        path: '/',
        route: healthRouter,
    },
    {
        path: '/users',
        route: userRouter,
    },
    {
        path: '/forms',
        route: formsRouter,
    },
];

defaultRoutes.forEach((route) => {
    console.log(route);
    router.use(route.path, route.route);
});

export default router;