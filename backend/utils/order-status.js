// Prisma client enum names -> nilai yang disimpan/dikirim (label DB).
// "Siap Diambil" memakai @map karena nama enum Prisma tidak boleh mengandung spasi.
export const STATUS_TO_LABEL = {
  Diproses: 'Diproses',
  Selesai: 'Selesai',
  Diterima: 'Diterima',
  Dicuci: 'Dicuci',
  Disetrika: 'Disetrika',
  Siap_Diambil: 'Siap Diambil'
};

export const ORDER_STATUS_LABELS = Object.values(STATUS_TO_LABEL);

const LABEL_TO_STATUS = Object.fromEntries(
  Object.entries(STATUS_TO_LABEL).map(([k, v]) => [v.toLowerCase(), k])
);
// Terima juga nama enum Prisma "Siap_Diambil"
LABEL_TO_STATUS['siap_diambil'] = 'Siap_Diambil';

/** Ubah input status (label atau nama enum) menjadi nama enum Prisma, atau null jika tidak valid. */
export function toPrismaStatus(value) {
  if (typeof value !== 'string') return null;
  return LABEL_TO_STATUS[value.trim().toLowerCase()] ?? null;
}

export function toStatusLabel(value) {
  return STATUS_TO_LABEL[value] ?? value;
}

export function serializeOrderan(order) {
  if (!order) return order;
  return { ...order, status: toStatusLabel(order.status) };
}
