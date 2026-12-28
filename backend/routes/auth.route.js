import { Router } from 'express';
import { loginAdmin } from '../controllers/auth.controller.js';
import { loginValidation } from '../validations/auth.validation.js';
import { loginRateLimiter } from '../middlewares/rate-limit.middleware.js';
import { noStore } from '../middlewares/cache.middleware.js';

const router = Router();

router.post('/login', noStore, loginRateLimiter, loginValidation, loginAdmin);

export default router;
