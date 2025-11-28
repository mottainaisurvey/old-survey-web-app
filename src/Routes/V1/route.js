import express from 'express';
import healthRouter from './health.js';
import userRouter from './users.js';
import formsRouter from './forms.js';
import filesRouter from './files.js';
import path from "path";
import formsSubmissionRouter from './formSubmission.js';
import companiesRouter from './companies.js';
import zohoAuthRouter from './zohoAuth.js';
import oauthRedirectRouter from './oauthRedirect.js';
import franchiseeRouter from './franchisee.js';

const __dirname = path.resolve();
const router = express.Router();
const buildPath = path.normalize(path.join(__dirname, '/public'));

const defaultRoutes = [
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
        path: '/companies',
        route: companiesRouter,
    },
     {
         path: '/forms/submit',
         route: formsSubmissionRouter,
     },
     {
         path: '/zoho',
         route: zohoAuthRouter,
     },
     {
         path: '/oauth',
         route: oauthRedirectRouter,
     },
     {
         path: '/franchisee',
         route: franchiseeRouter,
     }
];

defaultRoutes.forEach((route) => {
    console.log({ path: route.path });
    router.use(route.path, route.route);
});

router.use('/uploads', express.static(path.join(__dirname, '/uploads')));
router.use(express.static("public", { dotfiles: "allow" }));
// Catch-all route removed - will be added in server.js only for '/' mount point

export default router;