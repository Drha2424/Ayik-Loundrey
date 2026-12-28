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

const WITA_PARTS_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Makassar',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const MONTH_LONG = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

function getWitaYearMonth(dateValue) {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return null;
  const parts = WITA_PARTS_FMT.formatToParts(d);
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  return { year, month };
}

/**
 * GET /api/orderan/rekap?year=2026&month=all (Admin only)
 * Mengembalikan ringkasan pendapatan keseluruhan, bulan ini, periode terpilih,
 * breakdown bulanan Jan-Des untuk grafik, dan daftar riwayat pesanan terfilter.
 */
export const getOrderanRekap = async (req, res, next) => {
  try {
    const rawYear = req.query.year != null ? String(req.query.year).trim().toLowerCase() : '';
    const rawMonth = req.query.month != null ? String(req.query.month).trim().toLowerCase() : 'all';

    const nowYm = getWitaYearMonth(new Date());
    const currentYear = nowYm.year;
    const currentMonth = nowYm.month;

    let filterYear = currentYear;
    if (rawYear === 'all') {
      filterYear = 'all';
    } else if (rawYear !== '') {
      const parsed = Number(rawYear);
      if (!Number.isInteger(parsed) || parsed < 2000 || parsed > 2100) {
        return res.status(400).json({ status: 'error', message: 'Parameter year tidak valid' });
      }
      filterYear = parsed;
    }

    let filterMonth = 'all';
    if (rawMonth !== '' && rawMonth !== 'all') {
      const parsed = Number(rawMonth);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 12) {
        return res.status(400).json({ status: 'error', message: 'Parameter month harus 1-12 atau all' });
      }
      filterMonth = parsed;
    }
    if (filterYear === 'all') {
      filterMonth = 'all';
    }

    const allOrders = (await prisma.orderan.findMany({
      include: includeRel,
      orderBy: [{ waktu_masuk: 'desc' }, { id_orderan: 'desc' }]
    })).map(serializeOrderan);

    const yearSet = new Set([currentYear]);
    let totalPendapatanSemua = 0;
    let totalPendapatanBulanIni = 0;
    let totalPesananBulanIni = 0;

    const chartYear = filterYear === 'all' ? currentYear : filterYear;
    const monthly = MONTH_SHORT.map((label, idx) => ({
      month: idx + 1,
      label,
      full_label: MONTH_LONG[idx],
      pendapatan: 0,
      jumlah_pesanan: 0
    }));

    const filteredOrders = [];
    let totalPendapatanPeriode = 0;
    let diambilPeriode = 0;

    for (const o of allOrders) {
      const harga = Number(o.total_harga) || 0;
      totalPendapatanSemua += harga;

      const ym = getWitaYearMonth(o.waktu_masuk);
      if (ym) {
        yearSet.add(ym.year);
        if (ym.year === currentYear && ym.month === currentMonth) {
          totalPendapatanBulanIni += harga;
          totalPesananBulanIni += 1;
        }
        if (ym.year === chartYear && ym.month >= 1 && ym.month <= 12) {
          monthly[ym.month - 1].pendapatan += harga;
          monthly[ym.month - 1].jumlah_pesanan += 1;
        }
      }

      const matchYear = filterYear === 'all' || (ym && ym.year === filterYear);
      const matchMonth = filterMonth === 'all' || (ym && ym.month === filterMonth);
      if (matchYear && matchMonth) {
        filteredOrders.push(o);
        totalPendapatanPeriode += harga;
        if (o.status === 'Diambil') diambilPeriode += 1;
      }
    }

    const available_years = Array.from(yearSet).sort((a, b) => b - a);

    res.status(200).json({
      status: 'success',
      data: {
        filters: {
          year: filterYear,
          month: filterMonth,
          chart_year: chartYear
        },
        available_years,
        summary: {
          total_pendapatan_semua: totalPendapatanSemua,
          total_pesanan_semua: allOrders.length,
          total_pendapatan_periode: totalPendapatanPeriode,
          total_pesanan_periode: filteredOrders.length,
          total_pendapatan_bulan_ini: totalPendapatanBulanIni,
          total_pesanan_bulan_ini: totalPesananBulanIni,
          bulan_ini_label: MONTH_LONG[currentMonth - 1] + ' ' + currentYear,
          diambil_periode: diambilPeriode
        },
        monthly,
        orders: filteredOrders
      }
    });
  } catch (error) {
    next(error);
  }
};
