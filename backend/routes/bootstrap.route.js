import { Router } from 'express';
import { getBootstrap } from '../controllers/bootstrap.controller.js';
import { publicCacheHeaders } from '../middlewares/cache.middleware.js';

const router = Router();

router.get('/', publicCacheHeaders, getBootstrap);

export default router;
