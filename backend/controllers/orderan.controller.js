import prisma from '../configs/prisma.config.js';
import {
  parseOrderanBody,
  parseIdParam,
  computeTotalHarga,
  computeEstimasi
} from '../validations/data.validation.js';
import { serializeOrderan } from '../utils/order-status.js';
import { HttpError } from '../utils/http-error.js';

const includeRel = { layanan: true, paket: true };

async function loadRefs(idLayanan, idPaket) {
  const [layanan, paket] = await Promise.all([
    prisma.layanan.findUnique({ where: { id_layanan: idLayanan } }),
    prisma.paket.findUnique({ where: { id_paket: idPaket } })
  ]);
  if (!layanan) throw new HttpError(400, 'Layanan tidak ditemukan');
  if (!paket) throw new HttpError(400, 'Paket tidak ditemukan');
  return { layanan, paket };
}

export const getOrderan = async (req, res, next) => {
  try {
    const orderan = await prisma.orderan.findMany({
      include: includeRel,
      orderBy: [{ waktu_masuk: 'desc' }, { id_orderan: 'desc' }]
    });
    res.status(200).json({ status: 'success', data: orderan.map(serializeOrderan) });
  } catch (error) {
    next(error);
  }
};

export const getOrderanById = async (req, res, next) => {
  try {
    const id = parseIdParam(req.params.id);
    const orderan = await prisma.orderan.findUnique({
      where: { id_orderan: id },
      include: includeRel
    });
    if (!orderan) return res.status(404).json({ status: 'error', message: 'Orderan tidak ditemukan' });
    res.status(200).json({ status: 'success', data: serializeOrderan(orderan) });
  } catch (error) {
    next(error);
  }
};

export const createOrderan = async (req, res, next) => {
  try {
    const input = parseOrderanBody(req.body);
    const { layanan, paket } = await loadRefs(input.id_layanan, input.id_paket);

    const waktu_masuk = input.waktu_masuk ?? new Date();
    const data = {
      nama_pelanggan: input.nama_pelanggan,
      berat_laundry: input.berat_laundry,
      id_layanan: input.id_layanan,
      id_paket: input.id_paket,
      status: input.status ?? 'Diterima',
      waktu_masuk,
      // Dihitung di server, nilai dari klien diabaikan
      total_harga: computeTotalHarga({
        berat_laundry: input.berat_laundry,
        harga_per_kg: layanan.harga_per_kg,
        biaya_tambahan: paket.biaya_tambahan
      }),
      estimasi_selesai: computeEstimasi(waktu_masuk, paket.durasi_jam)
    };

    const orderan = await prisma.orderan.create({ data, include: includeRel });
    res.status(201).json({ status: 'success', data: serializeOrderan(orderan) });
  } catch (error) {
    next(error);
  }
};

export const updateOrderan = async (req, res, next) => {
  try {
    const id = parseIdParam(req.params.id);
    const input = parseOrderanBody(req.body, { partial: true });

    const existing = await prisma.orderan.findUnique({ where: { id_orderan: id } });
    if (!existing) return res.status(404).json({ status: 'error', message: 'Orderan tidak ditemukan' });

    const id_layanan = input.id_layanan ?? existing.id_layanan;
    const id_paket = input.id_paket ?? existing.id_paket;
    const berat = input.berat_laundry ?? existing.berat_laundry;
    const waktu_masuk = input.waktu_masuk ?? existing.waktu_masuk;

    // Bandingkan dengan data lama: kirim nilai yang sama tidak dianggap perubahan
    const beratChanged = input.berat_laundry !== undefined &&
      Number(input.berat_laundry) !== Number(existing.berat_laundry);
    const layananChanged = input.id_layanan !== undefined &&
      Number(input.id_layanan) !== Number(existing.id_layanan);
    const paketChanged = input.id_paket !== undefined &&
      Number(input.id_paket) !== Number(existing.id_paket);
    const waktuChanged = input.waktu_masuk !== undefined &&
      new Date(input.waktu_masuk).getTime() !== new Date(existing.waktu_masuk).getTime();

    const recalcTotal = beratChanged || layananChanged || paketChanged;
    const recalcEstimasi = waktuChanged || paketChanged;

    const data = { ...input };

    if (recalcTotal || recalcEstimasi) {
      const { layanan, paket } = await loadRefs(id_layanan, id_paket);
      // Dihitung ulang dari data DB hanya jika komponennya berubah; nilai dari klien selalu diabaikan
      if (recalcTotal) {
        data.total_harga = computeTotalHarga({
          berat_laundry: berat,
          harga_per_kg: layanan.harga_per_kg,
          biaya_tambahan: paket.biaya_tambahan
        });
      }
      if (recalcEstimasi) {
        data.estimasi_selesai = computeEstimasi(waktu_masuk, paket.durasi_jam);
      }
    }
    // Jika tidak ada perubahan terkait, total_harga & estimasi_selesai lama dipertahankan

    const orderan = await prisma.orderan.update({
      where: { id_orderan: id },
      data,
      include: includeRel
    });
    res.status(200).json({ status: 'success', data: serializeOrderan(orderan) });
  } catch (error) {
    next(error);
  }
};

export const deleteOrderan = async (req, res, next) => {
  try {
    const id = parseIdParam(req.params.id);
    await prisma.orderan.delete({ where: { id_orderan: id } });
    res.status(200).json({ status: 'success', message: 'Orderan berhasil dihapus' });
  } catch (error) {
    next(error);
  }
};
