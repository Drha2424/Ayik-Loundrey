/**
 * Header cache CDN Vercel untuk GET publik.
 * - Tanpa Authorization dan tanpa ?fresh=1  -> boleh di-cache CDN 60 detik (+SWR 300 detik)
 * - Dengan Authorization atau ?fresh=1       -> tidak di-cache (data admin selalu segar)
 */
export const publicCacheHeaders = (req, res, next) => {
  const hasAuth = Boolean(req.headers['authorization']);
  const fresh = req.query?.fresh === '1';

  if (hasAuth || fresh) {
    res.set('Cache-Control', 'private, no-store');
  } else {
    res.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    res.vary('Authorization');
  }
  next();
};

export const noStore = (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
};
