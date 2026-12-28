import crypto from 'node:crypto';
import prisma from '../configs/prisma.config.js';
import { serializeOrderan } from '../utils/order-status.js';
import { readWhatsappNumber } from './settings.controller.js';

/** ETag deterministik (SHA-1) dari payload data saja, tanpa generated_at. */
export function computeBootstrapETag(data) {
  const hash = crypto.createHash('sha1').update(JSON.stringify(data)).digest('hex');
  return '"' + hash + '"';
}

/** Cocokkan header If-None-Match (mendukung daftar, weak ETag W/, dan "*"). */
export function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch || !etag) return false;
  const strip = (v) => v.trim().replace(/^W\//, '');
  const target = strip(etag);
  return String(ifNoneMatch)
    .split(',')
    .map(strip)
    .some((candidate) => candidate === '*' || candidate === target);
}

/** GET /api/bootstrap: paket, layanan, orderan dalam satu request (menghindari 3x cold start). */
export const getBootstrap = async (req, res, next) => {
  try {
    const [paket, layanan, orderan, whatsapp_number] = await Promise.all([
      prisma.paket.findMany({ orderBy: { id_paket: 'asc' } }),
      prisma.layanan.findMany({ orderBy: { id_layanan: 'asc' } }),
      prisma.orderan.findMany({
        where: { status: { not: 'Diambil' } },
        include: { layanan: true, paket: true },
        orderBy: [{ waktu_masuk: 'desc' }, { id_orderan: 'desc' }]
      }),
      readWhatsappNumber()
    ]);

    const publicOrders = orderan.map(serializeOrderan).filter((o) => o.status !== 'Diambil');
    const data = { paket, layanan, orderan: publicOrders, whatsapp_number };
    const etag = computeBootstrapETag(data);
    res.set('ETag', etag);

    if (etagMatches(req.headers['if-none-match'], etag)) {
      // Header cache & Vary dari middleware tetap terkirim
      return res.status(304).end();
    }

    res.status(200).json({
      status: 'success',
      data,
      generated_at: new Date().toISOString()
    });
  } catch (error) {
    next(error);
  }
};
