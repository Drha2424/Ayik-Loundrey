import prisma from '../configs/prisma.config.js';
import { serializeOrderan } from '../utils/order-status.js';

/** GET /api/bootstrap: paket, layanan, orderan dalam satu request (menghindari 3x cold start). */
export const getBootstrap = async (req, res, next) => {
  try {
    const [paket, layanan, orderan] = await Promise.all([
      prisma.paket.findMany({ orderBy: { id_paket: 'asc' } }),
      prisma.layanan.findMany({ orderBy: { id_layanan: 'asc' } }),
      prisma.orderan.findMany({
        include: { layanan: true, paket: true },
        orderBy: [{ waktu_masuk: 'desc' }, { id_orderan: 'desc' }]
      })
    ]);

    res.status(200).json({
      status: 'success',
      data: { paket, layanan, orderan: orderan.map(serializeOrderan) },
      generated_at: new Date().toISOString()
    });
  } catch (error) {
    next(error);
  }
};
