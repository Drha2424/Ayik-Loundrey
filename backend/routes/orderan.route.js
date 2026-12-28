import { Router } from 'express';
import {
  getOrderan,
  getOrderanById,
  getOrderanRekap,
  createOrderan,
  updateOrderan,
  deleteOrderan
} from '../controllers/orderan.controller.js';
import { verifyToken } from '../middlewares/auth.middleware.js';
import { publicCacheHeaders, noStore } from '../middlewares/cache.middleware.js';

const router = Router();

router.get('/', publicCacheHeaders, getOrderan);
router.get('/rekap', verifyToken, noStore, getOrderanRekap);
router.get('/:id', publicCacheHeaders, getOrderanById);

router.use(verifyToken);
router.post('/', createOrderan);
router.put('/:id', updateOrderan);
router.delete('/:id', deleteOrderan);

export default router;
