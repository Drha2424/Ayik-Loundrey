/**
 * Header cache CDN Vercel untuk GET publik.
 * - Tanpa Authorization dan tanpa ?fresh=1  -> boleh di-cache CDN 5 detik (+SWR 15 detik),
 *   sehingga perubahan admin sampai ke perangkat lain dalam ~5-6 detik.
 * - Dengan Authorization atau ?fresh=1       -> tidak di-cache (data admin selalu segar)
 */
export const publicCacheHeaders = (req, res, next) => {
  const hasAuth = Boolean(req.headers['authorization']);
  const fresh = req.query?.fresh === '1';

  if (hasAuth || fresh) {
    res.set('Cache-Control', 'private, no-store');
  } else {
    res.set('Cache-Control', 'public, s-maxage=5, stale-while-revalidate=15');
    res.vary('Authorization');
  }
  next();
};

export const noStore = (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
};
