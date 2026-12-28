import { Router } from 'express';
import { getLayanan, getLayananById, createLayanan, updateLayanan, deleteLayanan } from '../controllers/layanan.controller.js';
import { verifyToken } from '../middlewares/auth.middleware.js';
import { publicCacheHeaders } from '../middlewares/cache.middleware.js';

const router = Router();

router.get('/', publicCacheHeaders, getLayanan);
router.get('/:id', publicCacheHeaders, getLayananById);

router.use(verifyToken);
router.post('/', createLayanan);
router.put('/:id', updateLayanan);
router.delete('/:id', deleteLayanan);

export default router;
