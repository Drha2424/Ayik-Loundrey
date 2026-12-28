import { badRequest } from '../utils/http-error.js';
import { ORDER_STATUS_LABELS, toPrismaStatus } from '../utils/order-status.js';

// Batas aman untuk kolom INT Postgres
const INT_MAX = 2147483647;

function ensureObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('Body permintaan tidak valid');
  }
  return body;
}

function parseId(value, field) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0 || n > INT_MAX) {
    throw badRequest(field + ' harus berupa bilangan bulat positif');
  }
  return n;
}

function parseIntField(value, field, { min = 0 } = {}) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > INT_MAX) {
    throw badRequest(field + ' harus berupa bilangan bulat >= ' + min);
  }
  return n;
}

function parseDecimal(value, field, { max = 99999999.99 } = {}) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n > max) {
    throw badRequest(field + ' harus berupa angka yang valid');
  }
  // Decimal(10,2)
  return Math.round(n * 100) / 100;
}

function parseString(value, field, { max = 100 } = {}) {
  if (typeof value !== 'string') throw badRequest(field + ' harus berupa teks');
  const s = value.trim();
  if (!s) throw badRequest(field + ' wajib diisi');
  if (s.length > max) throw badRequest(field + ' maksimal ' + max + ' karakter');
  return s;
}

function parseDate(value, field) {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw badRequest(field + ' harus berupa tanggal yang valid');
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw badRequest(field + ' harus berupa tanggal yang valid');
  return d;
}

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;

export function parseIdParam(value, field = 'id') {
  return parseId(value, field);
}

/** Whitelist field layanan. partial=true untuk PUT. */
export function parseLayananBody(body, { partial = false } = {}) {
  ensureObject(body);
  const data = {};
  if (has(body, 'nama_layanan')) data.nama_layanan = parseString(body.nama_layanan, 'nama_layanan');
  else if (!partial) throw badRequest('nama_layanan wajib diisi');

  if (has(body, 'harga_per_kg')) data.harga_per_kg = parseIntField(body.harga_per_kg, 'harga_per_kg', { min: 0 });
  else if (!partial) throw badRequest('harga_per_kg wajib diisi');

  if (partial && Object.keys(data).length === 0) throw badRequest('Tidak ada field yang valid untuk diperbarui');
  return data;
}

/** Whitelist field paket. partial=true untuk PUT. */
export function parsePaketBody(body, { partial = false } = {}) {
  ensureObject(body);
  const data = {};
  if (has(body, 'nama_paket')) data.nama_paket = parseString(body.nama_paket, 'nama_paket');
  else if (!partial) throw badRequest('nama_paket wajib diisi');

  if (has(body, 'durasi_jam')) data.durasi_jam = parseIntField(body.durasi_jam, 'durasi_jam', { min: 0 });
  else if (!partial) throw badRequest('durasi_jam wajib diisi');

  if (has(body, 'biaya_tambahan')) data.biaya_tambahan = parseIntField(body.biaya_tambahan, 'biaya_tambahan', { min: 0 });
  else if (!partial) throw badRequest('biaya_tambahan wajib diisi');

  if (partial && Object.keys(data).length === 0) throw badRequest('Tidak ada field yang valid untuk diperbarui');
  return data;
}

/**
 * Whitelist field orderan. total_harga & estimasi_selesai dari klien DIABAIKAN
 * karena selalu dihitung ulang di server.
 */
export function parseOrderanBody(body, { partial = false } = {}) {
  ensureObject(body);
  const data = {};

  if (has(body, 'nama_pelanggan')) data.nama_pelanggan = parseString(body.nama_pelanggan, 'nama_pelanggan');
  else if (!partial) throw badRequest('nama_pelanggan wajib diisi');

  if (has(body, 'berat_laundry')) {
    data.berat_laundry = parseDecimal(body.berat_laundry, 'berat_laundry');
    if (data.berat_laundry <= 0) throw badRequest('berat_laundry harus lebih dari 0');
  } else if (!partial) throw badRequest('berat_laundry wajib diisi');

  if (has(body, 'id_layanan')) data.id_layanan = parseId(body.id_layanan, 'id_layanan');
  else if (!partial) throw badRequest('id_layanan wajib diisi');

  if (has(body, 'id_paket')) data.id_paket = parseId(body.id_paket, 'id_paket');
  else if (!partial) throw badRequest('id_paket wajib diisi');

  if (has(body, 'status')) {
    const status = toPrismaStatus(body.status);
    if (!status) throw badRequest('status tidak valid. Pilihan: ' + ORDER_STATUS_LABELS.join(', '));
    data.status = status;
  }

  if (has(body, 'waktu_masuk')) data.waktu_masuk = parseDate(body.waktu_masuk, 'waktu_masuk');

  if (partial && Object.keys(data).length === 0) throw badRequest('Tidak ada field yang valid untuk diperbarui');
  return data;
}

/** total_harga = (harga_per_kg + biaya_tambahan) * berat, dibulatkan ke rupiah. */
export function computeTotalHarga({ berat_laundry, harga_per_kg, biaya_tambahan }) {
  const total = (Number(harga_per_kg) + Number(biaya_tambahan)) * Number(berat_laundry);
  return Math.round(total);
}

/** estimasi_selesai = waktu_masuk + durasi_jam jam. */
export function computeEstimasi(waktuMasuk, durasiJam) {
  return new Date(new Date(waktuMasuk).getTime() + Number(durasiJam) * 60 * 60 * 1000);
}

export const DEFAULT_WHATSAPP_NUMBER = '6281238704800';

/**
 * Normalisasi nomor WhatsApp Indonesia ke format digit bersih 628...
 * Menerima format 08..., +628..., 628..., atau 8... dengan spasi/strip/tanda kurung.
 */
export function normalizeWhatsappNumber(value) {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw badRequest('Nomor WhatsApp wajib diisi');
  }
  const raw = String(value).trim();
  if (!raw) throw badRequest('Nomor WhatsApp wajib diisi');
  if (/[^0-9+\s\-().]/.test(raw)) {
    throw badRequest('Nomor WhatsApp hanya boleh berisi angka, spasi, tanda +, -, atau kurung');
  }
  let digits = raw.replace(/[\s\-().]/g, '').replace(/^\+/, '');
  if (digits.startsWith('08')) {
    digits = '62' + digits.slice(1);
  } else if (digits.startsWith('8')) {
    digits = '62' + digits;
  }
  if (!/^628\d+$/.test(digits)) {
    throw badRequest('Nomor WhatsApp harus nomor Indonesia (diawali 08 atau 628)');
  }
  if (digits.length < 10 || digits.length > 15) {
    throw badRequest('Nomor WhatsApp harus terdiri dari 10 sampai 15 digit');
  }
  return digits;
}

export function parseWhatsappBody(body) {
  ensureObject(body);
  if (!has(body, 'whatsapp_number')) {
    throw badRequest('whatsapp_number wajib diisi');
  }
  return { whatsapp_number: normalizeWhatsappNumber(body.whatsapp_number) };
}
