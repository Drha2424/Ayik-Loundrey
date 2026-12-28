// Prisma client enum names -> nilai yang disimpan/dikirim (label DB).
// "Siap Diambil" memakai @map karena nama enum Prisma tidak boleh mengandung spasi.
export const STATUS_TO_LABEL = {
  Diproses: 'Diproses',
  Selesai: 'Selesai',
  Diterima: 'Diterima',
  Dicuci: 'Dicuci',
  Disetrika: 'Disetrika',
  Siap_Diambil: 'Siap Diambil',
  Diambil: 'Diambil'
};

// 4 tahap status aktif admin: Diterima, Diproses, Selesai, Diambil (tombol "Sudah Diambil").
// Enum Postgres tetap aditif (nilai lama tidak dihapus).
export const ORDER_STATUS_LABELS = ['Diterima', 'Diproses', 'Selesai', 'Diambil'];

// Status lama dari alur 5 tahap ditampilkan sebagai "Diproses" (tanpa mengubah baris di DB).
const LEGACY_IN_PROGRESS = new Set(['Dicuci', 'Disetrika', 'Siap Diambil', 'Siap_Diambil']);

// Input menerima 4 status aktif.
const LABEL_TO_STATUS = {
  diterima: 'Diterima',
  diproses: 'Diproses',
  selesai: 'Selesai',
  diambil: 'Diambil'
};

/** Ubah input status menjadi nama enum Prisma, atau null jika tidak valid / status lama. */
export function toPrismaStatus(value) {
  if (typeof value !== 'string') return null;
  return LABEL_TO_STATUS[value.trim().toLowerCase()] ?? null;
}

export function toStatusLabel(value) {
  if (LEGACY_IN_PROGRESS.has(value)) return 'Diproses';
  const label = STATUS_TO_LABEL[value] ?? value;
  return LEGACY_IN_PROGRESS.has(label) ? 'Diproses' : label;
}

export function serializeOrderan(order) {
  if (!order) return order;
  return { ...order, status: toStatusLabel(order.status) };
}
