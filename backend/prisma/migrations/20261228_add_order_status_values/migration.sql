-- Migrasi aditif: menambah tahap status laundry baru pada enum "OrderStatus".
-- Nilai lama ('Diproses', 'Selesai') tetap dipertahankan agar data lama kompatibel.
-- Aman dijalankan berulang (IF NOT EXISTS). Tidak mengubah/menghapus data apa pun.
--
-- Catatan Postgres: nilai enum yang baru ditambahkan tidak boleh dipakai dalam
-- transaksi yang sama. Jalankan setiap pernyataan secara terpisah (autocommit),
-- misalnya lewat Supabase SQL editor atau `psql -f`.

ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'Diterima';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'Dicuci';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'Disetrika';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'Siap Diambil';
