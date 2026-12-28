import { Router } from 'express';
import layananRoute from './layanan.route.js';
import paketRoute from './paket.route.js';
import orderanRoute from './orderan.route.js';
import authRoute from './auth.route.js';
import bootstrapRoute from './bootstrap.route.js';
import settingsRoute from './settings.route.js';

const router = Router();

router.use('/auth', authRoute);
router.use('/bootstrap', bootstrapRoute);
router.use('/settings', settingsRoute);
router.use('/layanan', layananRoute);
router.use('/paket', paketRoute);
router.use('/orderan', orderanRoute);

router.use((req, res) => {
  res.status(404).json({ status: 'error', message: 'Endpoint tidak ditemukan' });
});

export default router;
