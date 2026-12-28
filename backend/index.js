import express from 'express';
import pinoHttp from 'pino-http';
import cors from 'cors';
import 'dotenv/config';

import logger from './configs/logger.config.js';
import { corsOptions } from './configs/cors.config.js';
import router from './routes/index.route.js';

const app = express();
const port = process.env.PORT || 3000;

// Vercel berada di belakang proxy; diperlukan agar req.ip = IP klien asli (untuk rate limit)
app.set('trust proxy', 1);

app.use(pinoHttp({ logger }));
app.use(cors(corsOptions));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Express HANYA melayani API
app.use('/api', router);

// 404 di luar /api
app.use((req, res) => {
  res.status(404).json({ status: 'error', message: 'Tidak ditemukan' });
});

// Error Handler
app.use((err, req, res, next) => {
  const isProd = process.env.NODE_ENV === 'production';

  // Error validasi kita sendiri (4xx) aman ditampilkan
  if (err.status && err.status < 500) {
    return res.status(err.status).json({
      status: 'error',
      message: err.message,
      ...(err.details ? { errors: err.details } : {})
    });
  }

  // Body JSON rusak dari body-parser
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({ status: 'error', message: 'Format JSON tidak valid' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ status: 'error', message: 'Ukuran permintaan terlalu besar' });
  }

  // Error Prisma yang diketahui
  if (err.code === 'P2025') {
    return res.status(404).json({ status: 'error', message: 'Data tidak ditemukan' });
  }
  if (err.code === 'P2003' || err.code === 'P2014') {
    return res.status(409).json({ status: 'error', message: 'Data masih digunakan oleh data lain atau relasi tidak valid' });
  }
  if (err.code === 'P2002') {
    return res.status(409).json({ status: 'error', message: 'Data sudah ada' });
  }

  // Detail lengkap hanya di log server
  logger.error(err);
  res.status(500).json({
    status: 'error',
    message: isProd ? 'Terjadi kesalahan pada server' : (err.message || 'Internal Server Error')
  });
});

if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') {
  app.listen(port, () => {
    logger.info('Ayik Loundry API is running at http://localhost:' + port);
  });
}

export default app;
