import { Router } from 'express';
import { getPaket, getPaketById, createPaket, updatePaket, deletePaket } from '../controllers/paket.controller.js';
import { verifyToken } from '../middlewares/auth.middleware.js';
import { publicCacheHeaders } from '../middlewares/cache.middleware.js';

const router = Router();

router.get('/', publicCacheHeaders, getPaket);
router.get('/:id', publicCacheHeaders, getPaketById);

router.use(verifyToken);
router.post('/', createPaket);
router.put('/:id', updatePaket);
router.delete('/:id', deletePaket);

export default router;
