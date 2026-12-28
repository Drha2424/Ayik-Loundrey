import { Router } from 'express';
import { getWhatsappSetting, updateWhatsappSetting } from '../controllers/settings.controller.js';
import { verifyToken } from '../middlewares/auth.middleware.js';
import { publicCacheHeaders, noStore } from '../middlewares/cache.middleware.js';

const router = Router();

router.get('/whatsapp', publicCacheHeaders, getWhatsappSetting);
router.put('/whatsapp', verifyToken, noStore, updateWhatsappSetting);

export default router;
