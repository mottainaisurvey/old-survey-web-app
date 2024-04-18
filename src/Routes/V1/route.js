import express from 'express';
import healthRouter from './health.js';
import userRouter from './users.js';
import formsRouter from './forms.js';
import filesRouter from './files.js';
import path from "path";
import formsSubmissionRouter from './formSubmission.js';

const __dirname = path.resolve();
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
    {
        path: '/files',
        route: filesRouter,
    },
    {
        path: '/forms/submit',
        route: formsSubmissionRouter,

    }
];

defaultRoutes.forEach((route) => {
    console.log({path:route.path});    
    router.use(route.path, route.route);
});

router.use('/uploads', express.static(path.join(__dirname, '/uploads')));
router.use(express.static("public", { dotfiles: "allow" }));

export default router;