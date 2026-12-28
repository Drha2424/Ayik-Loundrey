const DEFAULT_ORIGINS = ['https://ayikloundry.vercel.app', 'https://ayikloundrey.vercel.app'];

const LOCALHOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export function getAllowedOrigins() {
  const fromEnv = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return [...new Set([...DEFAULT_ORIGINS, ...fromEnv])];
}

export function isOriginAllowed(origin) {
  if (!origin) return true; // request same-origin / non-browser (curl, server-to-server)
  if (getAllowedOrigins().includes(origin.replace(/\/$/, ''))) return true;
  return LOCALHOST_RE.test(origin);
}

export const corsOptions = {
  origin(origin, callback) {
    // Jangan lempar error (akan menjadi 500); cukup tidak kirim header CORS.
    callback(null, isOriginAllowed(origin));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'If-None-Match'],
  // Agar ETag /api/bootstrap bisa dibaca JS saat lintas origin (mis. dev lokal)
  exposedHeaders: ['ETag'],
  maxAge: 86400
};
