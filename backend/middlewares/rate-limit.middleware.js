/**
 * Rate limiter sederhana berbasis memori (tanpa dependensi tambahan).
 * Catatan: di serverless memori bersifat per-instance, jadi ini best-effort,
 * tetapi tetap menahan brute force dari instance yang sama.
 */
export function createRateLimiter({ windowMs, max, message }) {
  const hits = new Map();

  const cleanup = (now) => {
    for (const [key, entry] of hits) {
      if (now - entry.start >= windowMs) hits.delete(key);
    }
  };

  const limiter = (req, res, next) => {
    const now = Date.now();
    if (hits.size > 5000) cleanup(now);

    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    let entry = hits.get(key);
    if (!entry || now - entry.start >= windowMs) {
      entry = { start: now, count: 0 };
      hits.set(key, entry);
    }
    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(remaining));

    if (entry.count > max) {
      const retryAfter = Math.ceil((entry.start + windowMs - now) / 1000);
      res.set('Retry-After', String(Math.max(1, retryAfter)));
      res.set('Cache-Control', 'private, no-store');
      return res.status(429).json({ status: 'error', message });
    }
    next();
  };

  limiter.reset = () => hits.clear();
  return limiter;
}

export const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.LOGIN_RATE_LIMIT_MAX) || 10,
  message: 'Terlalu banyak percobaan login. Silakan coba lagi beberapa menit lagi.'
});
