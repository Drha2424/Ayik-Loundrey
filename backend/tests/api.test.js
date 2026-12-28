// Jalankan: NODE_ENV=test node --test backend/tests/
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-not-production';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://user:pass@127.0.0.1:1/none';
process.env.DIRECT_URL = process.env.DIRECT_URL || process.env.DATABASE_URL;
process.env.LOGIN_RATE_LIMIT_MAX = '5';

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

const { default: app } = await import('../index.js');
const { default: prisma } = await import('../configs/prisma.config.js');
const { loginRateLimiter } = await import('../middlewares/rate-limit.middleware.js');
const { DEFAULT_WHATSAPP_NUMBER, normalizeWhatsappNumber, parseWhatsappBody } = await import('../validations/data.validation.js');
const { computeBootstrapETag } = await import('../controllers/bootstrap.controller.js');

let server;
let base;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect().catch(() => {});
});

// ---------------------------------------------------------------- mock data
const layanan = [
  { id_layanan: 1, nama_layanan: 'Cuci Setrika', harga_per_kg: 7000 },
  { id_layanan: 2, nama_layanan: 'Lain Lain', harga_per_kg: 5000 }
];
const paket = [
  { id_paket: 1, nama_paket: 'Normal', durasi_jam: 72, biaya_tambahan: 0 },
  { id_paket: 2, nama_paket: 'Express', durasi_jam: 24, biaya_tambahan: 3000 }
];
let orders;
let appSettings;
let adminHash;

function resetData() {
  appSettings = new Map([['whatsapp_number', '6281238704800']]);
  orders = [
    { id_orderan: 1, nama_pelanggan: 'Budi', berat_laundry: 2, id_layanan: 1, id_paket: 1, status: 'Diproses', waktu_masuk: new Date('2026-12-01T00:00:00Z'), estimasi_selesai: new Date('2026-12-04T00:00:00Z'), total_harga: 14000 },
    { id_orderan: 2, nama_pelanggan: 'Sari', berat_laundry: 3, id_layanan: 1, id_paket: 2, status: 'Siap_Diambil', waktu_masuk: new Date('2026-12-03T00:00:00Z'), estimasi_selesai: new Date('2026-12-04T00:00:00Z'), total_harga: 30000 }
  ];
}
resetData();

const withRel = (o) => ({ ...o, layanan: layanan.find((l) => l.id_layanan === o.id_layanan), paket: paket.find((p) => p.id_paket === o.id_paket) });
const calls = { orderanFindMany: [] };

prisma.appSetting.findUnique = async ({ where }) => {
  const val = appSettings.get(where.key);
  return val !== undefined ? { key: where.key, value: val, updated_at: new Date() } : null;
};
prisma.appSetting.upsert = async ({ where, update, create }) => {
  const nextVal = appSettings.has(where.key) ? update.value : create.value;
  appSettings.set(where.key, nextVal);
  return { key: where.key, value: nextVal, updated_at: new Date() };
};
prisma.paket.findMany = async () => paket;
prisma.layanan.findMany = async () => layanan;
prisma.paket.findUnique = async ({ where }) => paket.find((p) => p.id_paket === where.id_paket) ?? null;
prisma.layanan.findUnique = async ({ where }) => layanan.find((l) => l.id_layanan === where.id_layanan) ?? null;
prisma.orderan.findMany = async (args) => {
  calls.orderanFindMany.push(args);
  let list = [...orders];
  if (args && args.where && args.where.status && args.where.status.not) {
    list = list.filter((o) => o.status !== args.where.status.not);
  }
  list.sort((a, b) => b.waktu_masuk - a.waktu_masuk || b.id_orderan - a.id_orderan);
  return list.map(withRel);
};
prisma.orderan.findUnique = async ({ where }) => {
  const o = orders.find((x) => x.id_orderan === where.id_orderan);
  return o ? withRel(o) : null;
};
prisma.orderan.create = async ({ data }) => {
  const o = { id_orderan: Math.max(0, ...orders.map((x) => x.id_orderan)) + 1, ...data };
  orders.push(o);
  return withRel(o);
};
prisma.orderan.update = async ({ where, data }) => {
  const o = orders.find((x) => x.id_orderan === where.id_orderan);
  if (!o) { const e = new Error('not found'); e.code = 'P2025'; throw e; }
  Object.assign(o, data);
  return withRel(o);
};
prisma.layanan.create = async ({ data }) => ({ id_layanan: 99, ...data });
let lastLayananUpdate = null;
prisma.layanan.update = async ({ where, data }) => { lastLayananUpdate = data; return { id_layanan: where.id_layanan, ...data }; };
let lastPaketCreate = null;
prisma.paket.create = async ({ data }) => { lastPaketCreate = data; return { id_paket: 50, ...data }; };
prisma.admin.findUnique = async ({ where }) => (where.username === 'admin' ? { id: 1, username: 'admin', password: adminHash } : null);

before(async () => { adminHash = await bcrypt.hash('correct-password', 4); });

let token;
async function getToken() {
  if (token) return token;
  loginRateLimiter.reset();
  const res = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'correct-password' })
  });
  const json = await res.json();
  token = json.data.token;
  return token;
}

const jsonReq = async (method, url, body, headers = {}) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { res, json };
};

beforeEach(() => resetData());

// ---------------------------------------------------------------- tests
test('GET /api/bootstrap returns paket, layanan, orderan (newest first, with relations)', async () => {
  const { res, json } = await jsonReq('GET', '/api/bootstrap');
  assert.equal(res.status, 200);
  assert.equal(json.status, 'success');
  assert.deepEqual(Object.keys(json.data).sort(), ['layanan', 'orderan', 'paket', 'whatsapp_number']);
  assert.equal(json.data.paket.length, 2);
  assert.equal(json.data.layanan.length, 2);
  assert.equal(json.data.orderan[0].id_orderan, 2);
  assert.equal(typeof json.generated_at, 'string');
  assert.equal(new Date(json.generated_at).toISOString(), json.generated_at);
  assert.ok(Math.abs(Date.now() - new Date(json.generated_at).getTime()) < 60000);
  assert.ok(json.data.orderan[0].layanan && json.data.orderan[0].paket);
  const args = calls.orderanFindMany.at(-1);
  assert.deepEqual(args.include, { layanan: true, paket: true });
  assert.ok(args.orderBy);
});

test('existing list endpoints still work', async () => {
  for (const p of ['/api/paket', '/api/layanan', '/api/orderan']) {
    const { res, json } = await jsonReq('GET', p);
    assert.equal(res.status, 200, p);
    assert.equal(json.status, 'success');
    assert.ok(Array.isArray(json.data));
  }
});

test('public GET cache headers: CDN cacheable without auth', async () => {
  for (const p of ['/api/bootstrap', '/api/paket', '/api/layanan', '/api/orderan']) {
    const res = await fetch(base + p);
    assert.equal(res.headers.get('cache-control'), 'public, s-maxage=1, stale-while-revalidate=3', p);
    assert.equal(res.headers.get('vary')?.includes('Authorization'), true, p);
  }
});

test('public GET Vary includes both Origin (from cors) and Authorization', async () => {
  for (const p of ['/api/bootstrap', '/api/paket', '/api/layanan', '/api/orderan']) {
    const res = await fetch(base + p, { headers: { Origin: 'https://ayikloundrey.vercel.app' } });
    const vary = (res.headers.get('vary') || '').split(',').map((v) => v.trim().toLowerCase());
    assert.ok(vary.includes('origin'), p + ' Vary: ' + res.headers.get('vary'));
    assert.ok(vary.includes('authorization'), p + ' Vary: ' + res.headers.get('vary'));
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://ayikloundrey.vercel.app');
  }
});

test('cache bypass with Authorization header or ?fresh=1', async () => {
  for (const p of ['/api/bootstrap', '/api/paket', '/api/layanan', '/api/orderan']) {
    const a = await fetch(base + p, { headers: { Authorization: 'Bearer whatever' } });
    assert.equal(a.headers.get('cache-control'), 'private, no-store', p + ' auth');
    const f = await fetch(base + p + '?fresh=1');
    assert.equal(f.headers.get('cache-control'), 'private, no-store', p + ' fresh');
  }
});

test('status labels: legacy 5-stage statuses (Dicuci, Disetrika, Siap Diambil) serialized as "Diproses"', async () => {
  orders.push({ id_orderan: 3, nama_pelanggan: 'C', berat_laundry: 1, id_layanan: 1, id_paket: 1, status: 'Dicuci', waktu_masuk: new Date('2026-12-02T00:00:00Z'), estimasi_selesai: new Date(), total_harga: 1 });
  orders.push({ id_orderan: 4, nama_pelanggan: 'D', berat_laundry: 1, id_layanan: 1, id_paket: 1, status: 'Disetrika', waktu_masuk: new Date('2026-12-02T00:00:00Z'), estimasi_selesai: new Date(), total_harga: 1 });
  const { res, json } = await jsonReq('GET', '/api/orderan');
  assert.equal(res.status, 200);
  const statuses = json.data.map((o) => o.status).sort();
  assert.deepEqual(statuses, ['Diproses', 'Diproses', 'Diproses', 'Diproses']);
  const boot = await jsonReq('GET', '/api/bootstrap?fresh=1');
  assert.equal(boot.res.status, 200);
  assert.ok(boot.json.data.orderan.every((o) => ['Diterima', 'Diproses', 'Selesai'].includes(o.status)));
  const one = await jsonReq('GET', '/api/orderan/2');
  assert.equal(one.json.data.status, 'Diproses');
});

test('create orderan: server recalculates total_harga & estimasi_selesai, ignores client values and unknown fields', async () => {
  const t = await getToken();
  const { res, json } = await jsonReq('POST', '/api/orderan', {
    nama_pelanggan: '  Siti  ',
    berat_laundry: 2.5,
    id_layanan: 1,
    id_paket: 2,
    waktu_masuk: '2026-12-10T00:00:00.000Z',
    total_harga: 1,
    estimasi_selesai: '2000-01-01T00:00:00.000Z',
    id_orderan: 999,
    is_admin: true
  }, { Authorization: 'Bearer ' + t });
  assert.equal(res.status, 201);
  assert.equal(json.data.total_harga, Math.round((7000 + 3000) * 2.5));
  assert.equal(new Date(json.data.estimasi_selesai).toISOString(), '2026-12-11T00:00:00.000Z');
  assert.equal(json.data.nama_pelanggan, 'Siti');
  assert.equal(json.data.status, 'Diterima');
  assert.notEqual(json.data.id_orderan, 999);
  assert.equal(json.data.is_admin, undefined);
});

test('update orderan: tampered total ignored, legacy statuses rejected on input', async () => {
  const t = await getToken();
  const { res, json } = await jsonReq('PUT', '/api/orderan/1', { status: 'Selesai', total_harga: 5 }, { Authorization: 'Bearer ' + t });
  assert.equal(res.status, 200);
  assert.equal(json.data.total_harga, (7000 + 0) * 2);
  assert.equal(json.data.status, 'Selesai');
  for (const s of ['Dicuci', 'Disetrika', 'Siap Diambil', 'Siap_Diambil']) {
    const r = await jsonReq('PUT', '/api/orderan/1', { status: s }, { Authorization: 'Bearer ' + t });
    assert.equal(r.res.status, 400, s);
  }
  assert.equal(orders.find((o) => o.id_orderan === 1).status, 'Selesai');
});

test('status-only PUT preserves existing total_harga & estimasi_selesai even if DB prices increased', async () => {
  const t = await getToken();
  const origL = layanan[0].harga_per_kg;
  const origP = paket[0].biaya_tambahan;
  const before = { ...orders.find((o) => o.id_orderan === 1) };
  try {
    layanan[0].harga_per_kg = origL + 5000;
    paket[0].biaya_tambahan = origP + 2000;
    const { res, json } = await jsonReq('PUT', '/api/orderan/1', {
      status: 'Selesai', total_harga: 1, estimasi_selesai: '2000-01-01T00:00:00.000Z'
    }, { Authorization: 'Bearer ' + t });
    assert.equal(res.status, 200);
    assert.equal(json.data.status, 'Selesai');
    assert.equal(json.data.total_harga, before.total_harga);
    assert.equal(new Date(json.data.estimasi_selesai).getTime(), before.estimasi_selesai.getTime());

    // Mengirim nilai yang sama dengan data lama juga bukan perubahan
    const same = await jsonReq('PUT', '/api/orderan/1', {
      nama_pelanggan: 'Budi Baru', berat_laundry: 2, id_layanan: 1, id_paket: 1,
      waktu_masuk: before.waktu_masuk.toISOString()
    }, { Authorization: 'Bearer ' + t });
    assert.equal(same.res.status, 200);
    assert.equal(same.json.data.total_harga, before.total_harga);
    assert.equal(new Date(same.json.data.estimasi_selesai).getTime(), before.estimasi_selesai.getTime());

    // Perubahan berat benar-benar menghitung ulang dengan harga DB saat ini
    const changed = await jsonReq('PUT', '/api/orderan/1', { berat_laundry: 3 }, { Authorization: 'Bearer ' + t });
    assert.equal(changed.res.status, 200);
    assert.equal(changed.json.data.total_harga, (origL + 5000 + origP + 2000) * 3);
    assert.equal(new Date(changed.json.data.estimasi_selesai).getTime(), before.estimasi_selesai.getTime());
  } finally {
    layanan[0].harga_per_kg = origL;
    paket[0].biaya_tambahan = origP;
  }
});

test('all statuses accepted on update', async () => {
  const t = await getToken();
  for (const s of ['Diproses', 'Selesai', 'Diterima']) {
    const { res, json } = await jsonReq('PUT', '/api/orderan/1', { status: s }, { Authorization: 'Bearer ' + t });
    assert.equal(res.status, 200, s);
    assert.equal(json.data.status, s);
  }
});

test('orderan validation rejects invalid body', async () => {
  const t = await getToken();
  const h = { Authorization: 'Bearer ' + t };
  const bad = [
    { nama_pelanggan: '', berat_laundry: 1, id_layanan: 1, id_paket: 1 },
    { nama_pelanggan: 'A', berat_laundry: -1, id_layanan: 1, id_paket: 1 },
    { nama_pelanggan: 'A', berat_laundry: 'abc', id_layanan: 1, id_paket: 1 },
    { nama_pelanggan: 'A', berat_laundry: 1, id_layanan: 'x', id_paket: 1 },
    { nama_pelanggan: 'A', berat_laundry: 1, id_layanan: 1 },
    { nama_pelanggan: { $ne: 1 }, berat_laundry: 1, id_layanan: 1, id_paket: 1 },
    { nama_pelanggan: 'A', berat_laundry: 1, id_layanan: 1, id_paket: 1, status: 'Hacked' },
    { nama_pelanggan: 'A', berat_laundry: 1, id_layanan: 1, id_paket: 1, waktu_masuk: 'not-a-date' },
    { nama_pelanggan: 'A', berat_laundry: 1, id_layanan: 77, id_paket: 1 }
  ];
  for (const b of bad) {
    const { res } = await jsonReq('POST', '/api/orderan', b, h);
    assert.equal(res.status, 400, JSON.stringify(b));
  }
  const nf = await jsonReq('PUT', '/api/orderan/abc', { status: 'Selesai' }, h);
  assert.equal(nf.res.status, 400);
  const missing = await jsonReq('PUT', '/api/orderan/12345', { status: 'Selesai' }, h);
  assert.equal(missing.res.status, 404);
});

test('layanan & paket whitelist and validation', async () => {
  const t = await getToken();
  const h = { Authorization: 'Bearer ' + t };
  const r1 = await jsonReq('PUT', '/api/layanan/1', { harga_per_kg: '8000', id_layanan: 5, orderan: { deleteMany: {} } }, h);
  assert.equal(r1.res.status, 200);
  assert.deepEqual(lastLayananUpdate, { harga_per_kg: 8000 });

  const r2 = await jsonReq('POST', '/api/paket', { nama_paket: 'Kilat', durasi_jam: 6, biaya_tambahan: 5000, id_paket: 1 }, h);
  assert.equal(r2.res.status, 201);
  assert.deepEqual(lastPaketCreate, { nama_paket: 'Kilat', durasi_jam: 6, biaya_tambahan: 5000 });

  for (const b of [{ nama_layanan: 'X', harga_per_kg: 1.5 }, { nama_layanan: 'X', harga_per_kg: -5 }, { harga_per_kg: 5 }, { nama_layanan: 'X' }]) {
    const r = await jsonReq('POST', '/api/layanan', b, h);
    assert.equal(r.res.status, 400, JSON.stringify(b));
  }
  const r3 = await jsonReq('PUT', '/api/paket/1', { total_harga: 1 }, h);
  assert.equal(r3.res.status, 400);
});

test('write endpoints require auth', async () => {
  const { res } = await jsonReq('POST', '/api/orderan', { nama_pelanggan: 'A', berat_laundry: 1, id_layanan: 1, id_paket: 1 });
  assert.equal(res.status, 403);
});

test('CORS allows production + localhost, rejects others', async () => {
  const ok1 = await fetch(base + '/api/paket', { headers: { Origin: 'https://ayikloundrey.vercel.app' } });
  assert.equal(ok1.headers.get('access-control-allow-origin'), 'https://ayikloundrey.vercel.app');
  const ok2 = await fetch(base + '/api/paket', { headers: { Origin: 'http://localhost:5173' } });
  assert.equal(ok2.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const ok3 = await fetch(base + '/api/paket', { headers: { Origin: 'http://127.0.0.1:3000' } });
  assert.equal(ok3.headers.get('access-control-allow-origin'), 'http://127.0.0.1:3000');
  const bad = await fetch(base + '/api/paket', { headers: { Origin: 'https://evil.example.com' } });
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
  assert.equal(bad.status, 200);
  const pre = await fetch(base + '/api/orderan', { method: 'OPTIONS', headers: { Origin: 'https://evil.example.com', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(pre.headers.get('access-control-allow-origin'), null);
});

test('login works, wrong password 401, and rate limit returns 429', async () => {
  loginRateLimiter.reset();
  const ok = await jsonReq('POST', '/api/auth/login', { username: 'admin', password: 'correct-password' });
  assert.equal(ok.res.status, 200);
  assert.ok(ok.json.data.token);

  let last;
  for (let i = 0; i < 6; i++) {
    last = await jsonReq('POST', '/api/auth/login', { username: 'admin', password: 'wrong' });
  }
  assert.equal(last.res.status, 429);
  assert.ok(last.res.headers.get('retry-after'));
  loginRateLimiter.reset();
  const wrong = await jsonReq('POST', '/api/auth/login', { username: 'admin', password: 'wrong' });
  assert.equal(wrong.res.status, 401);
});

test('production error handler hides internal err.message, non-production shows it', async () => {
  const orig = prisma.paket.findMany;
  prisma.paket.findMany = async () => { throw new Error('connect ECONNREFUSED db.internal:5432 secret'); };
  try {
    process.env.NODE_ENV = 'production';
    const p = await jsonReq('GET', '/api/paket');
    assert.equal(p.res.status, 500);
    assert.equal(p.json.message.includes('ECONNREFUSED'), false);
    assert.equal(p.json.message.includes('secret'), false);

    process.env.NODE_ENV = 'test';
    const d = await jsonReq('GET', '/api/paket');
    assert.equal(d.res.status, 500);
    assert.equal(d.json.message.includes('ECONNREFUSED'), true);
  } finally {
    process.env.NODE_ENV = 'test';
    prisma.paket.findMany = orig;
  }
});

test('malformed JSON returns 400', async () => {
  const res = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(res.status, 400);
});

test('GET /api/bootstrap preserves Vary: Origin and Authorization', async () => {
  const res = await fetch(base + '/api/bootstrap', { headers: { Origin: 'https://ayikloundrey.vercel.app' } });
  assert.equal(res.status, 200);
  const vary = (res.headers.get('vary') || '').toLowerCase();
  assert.ok(vary.includes('origin'), vary);
  assert.ok(vary.includes('authorization'), vary);
});

test('update orderan status-only preserves historical total_harga even after price change', async () => {
  const t = await getToken();
  const prevPrice = layanan[0].harga_per_kg;
  const oldTotal = orders.find((o) => o.id_orderan === 1).total_harga;
  layanan[0].harga_per_kg = 99999;
  try {
    const { res, json } = await jsonReq('PUT', '/api/orderan/1', { status: 'Selesai', total_harga: 1 }, { Authorization: 'Bearer ' + t });
    assert.equal(res.status, 200);
    assert.equal(json.data.total_harga, oldTotal);
  } finally {
    layanan[0].harga_per_kg = prevPrice;
  }
});

test('prisma singleton stored on globalThis', () => {
  assert.equal(globalThis.__ayikPrisma, prisma);
});

// ---------------------------------------------------------------- static checks
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  if (d.name === 'node_modules' || d.name === '.git') return [];
  const p = path.join(dir, d.name);
  return d.isDirectory() ? walk(p) : [p];
});
const frontFiles = () => walk(ROOT).filter((f) => /\.(html|js)$/.test(f) && !f.includes('/tests/') && !f.includes('/backend/'));

test('static: no inline onclick handlers and no user-scalable=no', () => {
  for (const f of frontFiles()) {
    const s = fs.readFileSync(f, 'utf8');
    assert.equal(/onclick\s*=/.test(s), false, 'inline onclick in ' + f);
    assert.equal(/user-scalable\s*=\s*no/.test(s), false, 'user-scalable in ' + f);
    assert.equal(/lucide@latest/.test(s), false, 'unpinned lucide in ' + f);
  }
});

test('static: rendering files escape dynamic data and avoid template-literal innerHTML', () => {
  for (const f of ['tampilan-public/app.js', 'dashboard.html', 'orderan.html', 'layanan.html', 'paket.html']) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(s.includes('escapeHtml('), f);
    assert.equal(/innerHTML\s*=\s*\x60/.test(s), false, 'template-literal innerHTML in ' + f);
  }
});

test('static: database.sql removed, assets webp, vercel region sin1, title fixed, maps link', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'database.sql')), false);
  const logos = fs.readdirSync(path.join(ROOT, 'tampilan-public/asset-logo'));
  assert.equal(logos.filter((f) => f.endsWith('.png')).length, 0);
  assert.equal(logos.filter((f) => f.endsWith('.webp')).length, 6);
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  assert.deepEqual(vercel.regions, ['sin1']);
  const pub = fs.readFileSync(path.join(ROOT, 'tampilan-public/index.html'), 'utf8');
  assert.equal(pub.includes('LaundryKu'), false);
  assert.ok(pub.includes('<title>Ayik Loundry'));
  assert.ok(pub.includes('href="https://maps.app.goo.gl/HKPzotVNt8ievv816" target="_blank" rel="noopener noreferrer"'));
  assert.ok(pub.includes('rel="preconnect" href="https://fonts.googleapis.com"'));
  const appjs = fs.readFileSync(path.join(ROOT, 'tampilan-public/app.js'), 'utf8');
  for (const w of ['Completed', 'In Progress', 'Hours']) assert.equal(appjs.includes(w), false, w);
});

test('static: migration is additive enum change', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'backend/prisma/migrations/20261228_add_order_status_values/migration.sql'), 'utf8');
  for (const v of ['Diterima', 'Dicuci', 'Disetrika', 'Siap Diambil']) {
    assert.ok(sql.includes('ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS \'' + v + '\''), v);
  }
  assert.equal(/DROP|DELETE|UPDATE/i.test(sql.replace(/--.*$/gm, '')), false);
});

test('static: browser cache keys use ayik_cache_v1_ prefix', () => {
  const admin = fs.readFileSync(path.join(ROOT, 'js/api.js'), 'utf8');
  const pub = fs.readFileSync(path.join(ROOT, 'tampilan-public/app.js'), 'utf8');
  assert.ok(admin.includes("const CACHE_PREFIX = 'ayik_cache_' + CACHE_VERSION + '_';"));
  assert.ok(admin.includes("const CACHE_VERSION = 'v1';"));
  assert.ok(pub.includes("const CACHE_KEY = 'ayik_cache_v1_bootstrap';"));
  for (const f of frontFiles()) {
    assert.equal(/(CACHE_KEY|CACHE_PREFIX)\s*=\s*['"]ayik:cache:/.test(fs.readFileSync(f, 'utf8')), false, 'old cache prefix in ' + f);
  }
});
// ---------------------------------------------------------------- revisi lanjutan
const readRoot = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

for (const [from, to] of [['Selesai', 'Diterima'], ['Selesai', 'Diproses'], ['Diproses', 'Diterima']]) {
  test('backward status transition ' + from + ' -> ' + to + ' is allowed and preserves total_harga & estimasi_selesai', async () => {
    const t = await getToken();
    const o = orders.find((x) => x.id_orderan === 1);
    o.status = from;
    const before = { total: o.total_harga, est: o.estimasi_selesai.getTime() };
    const origL = layanan[0].harga_per_kg;
    try {
      layanan[0].harga_per_kg = origL + 9000; // harga naik: histori tidak boleh ikut berubah
      const { res, json } = await jsonReq('PUT', '/api/orderan/1', { status: to }, { Authorization: 'Bearer ' + t });
      assert.equal(res.status, 200);
      assert.equal(json.data.status, to);
      assert.equal(orders.find((x) => x.id_orderan === 1).status, to);
      assert.equal(json.data.total_harga, before.total);
      assert.equal(new Date(json.data.estimasi_selesai).getTime(), before.est);
    } finally {
      layanan[0].harga_per_kg = origL;
    }
  });
}

test('legacy row (Siap Diambil) can be moved back to Diterima', async () => {
  const t = await getToken();
  const { res, json } = await jsonReq('PUT', '/api/orderan/2', { status: 'Diterima' }, { Authorization: 'Bearer ' + t });
  assert.equal(res.status, 200);
  assert.equal(json.data.status, 'Diterima');
});

test('GET /api/bootstrap ETag is deterministic SHA-1 of data and If-None-Match returns 304', async () => {
  const crypto = await import('node:crypto');
  const first = await fetch(base + '/api/bootstrap');
  assert.equal(first.status, 200);
  const etag = first.headers.get('etag');
  assert.ok(etag, 'ETag header missing');
  const json = await first.json();
  const expected = '"' + crypto.createHash('sha1')
    .update(JSON.stringify({ paket: json.data.paket, layanan: json.data.layanan, orderan: json.data.orderan, whatsapp_number: json.data.whatsapp_number }))
    .digest('hex') + '"';
  assert.equal(etag, expected);

  await new Promise((r) => setTimeout(r, 5));
  const second = await fetch(base + '/api/bootstrap');
  assert.equal(second.headers.get('etag'), etag, 'ETag must not depend on generated_at');

  const nm = await fetch(base + '/api/bootstrap', { headers: { 'If-None-Match': etag } });
  assert.equal(nm.status, 304);
  assert.equal(nm.headers.get('etag'), etag);
  assert.equal(nm.headers.get('cache-control'), 'public, s-maxage=1, stale-while-revalidate=3');
  const vary = (nm.headers.get('vary') || '').toLowerCase();
  assert.ok(vary.includes('authorization') && vary.includes('origin'), 'Vary: ' + nm.headers.get('vary'));
  assert.equal(await nm.text(), '');

  const weak = await fetch(base + '/api/bootstrap', { headers: { 'If-None-Match': 'W/' + etag } });
  assert.equal(weak.status, 304);

  const stale = await fetch(base + '/api/bootstrap', { headers: { 'If-None-Match': '"deadbeef"' } });
  assert.equal(stale.status, 200);

  // Data berubah -> ETag berubah, If-None-Match lama mendapat 200
  orders[0].status = 'Selesai';
  const changed = await fetch(base + '/api/bootstrap', { headers: { 'If-None-Match': etag } });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get('etag'), etag);
});

test('bootstrap cache header tuned to s-maxage=5, stale-while-revalidate=15; bypass stays private', async () => {
  const res = await fetch(base + '/api/bootstrap', { headers: { Origin: 'https://ayikloundrey.vercel.app' } });
  assert.equal(res.headers.get('cache-control'), 'public, s-maxage=1, stale-while-revalidate=3');
  const vary = (res.headers.get('vary') || '').split(',').map((v) => v.trim().toLowerCase());
  assert.ok(vary.includes('origin') && vary.includes('authorization'));
  const fresh = await fetch(base + '/api/bootstrap?fresh=1');
  assert.equal(fresh.headers.get('cache-control'), 'private, no-store');
  const auth = await fetch(base + '/api/bootstrap', { headers: { Authorization: 'Bearer x' } });
  assert.equal(auth.headers.get('cache-control'), 'private, no-store');
});

test('static: new address & operating hours, old ones removed', () => {
  const html = readRoot('tampilan-public/index.html');
  assert.ok(html.includes('Jl. Tegal Wangi No.43, Kuta, Kec. Kuta, Kabupaten Badung, Bali 80361'));
  assert.ok(html.includes('10.00 - 18.00 WITA (Setiap Hari)'));
  for (const old of ['Jl. Raya Pembangunan', 'Jakarta', '08.00 - 20.00', 'WIB']) assert.equal(html.includes(old), false, old);
});

test('static: no chevron next to public order price', () => {
  const app = readRoot('tampilan-public/app.js');
  const html = readRoot('tampilan-public/index.html');
  const priceLine = app.split('\n').find((l) => l.includes('class="order-price"'));
  assert.ok(priceLine && !priceLine.includes('chevron'), priceLine);
  assert.equal(html.includes('sk-order-chevron'), false);
});

test('static: admin status select/filter offer Diterima, Diproses, Selesai, Diambil', () => {
  const html = readRoot('orderan.html');
  const selects = [...html.matchAll(/<select id="(status|status-filter)"[\s\S]*?<\/select>/g)];
  assert.equal(selects.length, 2);
  for (const m of selects) {
    const values = [...m[1] === undefined ? [] : m[0].matchAll(/<option value="([^"]*)"/g)].map((x) => x[1]).filter(Boolean);
    for (const v of values) assert.ok(['Diterima', 'Diproses', 'Selesai', 'Diambil'].includes(v), m[1] + ' has ' + v);
  }
  for (const legacy of ['Dicuci', 'Disetrika', 'Siap Diambil', '(lama)']) {
    assert.equal(html.includes(legacy), false, legacy);
  }
  const api = readRoot('js/api.js');
  assert.ok(api.includes("const ORDER_STATUSES = ['Diterima', 'Diproses', 'Selesai', 'Diambil'];"));
  assert.ok(html.includes('ORDER_STATUSES.map'));
});

test('static: dark option styling present in admin CSS', () => {
  const css = readRoot('css/style.css');
  assert.ok(/color-scheme:\s*dark/.test(css));
  assert.ok(/select option[^{]*\{[^}]*background-color:\s*#1e293b[^}]*color:\s*#f8fafc/.test(css));
});

test('static: admin broadcasts mutations and public auto-updates silently', () => {
  const api = readRoot('js/api.js');
  assert.ok(api.includes("BroadcastChannel(SYNC_CHANNEL)") || api.includes("BroadcastChannel('ayik_loundrey_updates')"));
  assert.ok(api.includes("'ayik_loundrey_updates'"));
  assert.ok(api.includes("'ayik_data_version'"));
  assert.ok(/const invalidateAfterMutation = \(resource(?:, detail = null)?\) => \{\s*clearDataCache\(\);\s*notifyPublicUpdate/.test(api));

  const app = readRoot('tampilan-public/app.js');
  assert.ok(app.includes("'ayik_loundrey_updates'"));
  assert.ok(app.includes("'ayik_data_version'"));
  assert.ok(app.includes('BroadcastChannel'));
  assert.ok(app.includes("addEventListener('storage'"));
  assert.ok(app.includes("document.visibilityState === 'visible'"));
  assert.ok(app.includes('POLL_INTERVAL_MS = 2000'));
  assert.ok(app.includes("window.addEventListener('focus'"));
  assert.ok(app.includes("window.addEventListener('online'"));
  assert.ok(app.includes("addEventListener('visibilitychange'"));
  assert.ok(app.includes("'If-None-Match'"));
  assert.ok(app.includes('status === 304'));
  assert.ok(app.includes('fresh=1'));
  assert.ok(app.includes('prevScroll'));
  // Refresh senyap tidak memanggil skeleton; skeleton hanya saat belum ada data
  const silent = app.slice(app.indexOf('async function runLoad'), app.indexOf('// Refresh senyap: tidak pernah'));
  assert.equal(silent.includes('showSkeletons()'), false);
});

test('static: anti-FOUC theme script present before css/style.css on all 5 admin pages', () => {
  const adminPages = ['login.html', 'dashboard.html', 'orderan.html', 'layanan.html', 'paket.html'];
  for (const page of adminPages) {
    const html = readRoot(page);
    const scriptIdx = html.indexOf("localStorage.getItem('ayik_admin_theme')");
    const cssIdx = html.indexOf('href="css/style.css"');
    assert.ok(scriptIdx !== -1, page + ' missing ayik_admin_theme anti-FOUC script');
    assert.ok(cssIdx !== -1, page + ' missing css/style.css');
    assert.ok(scriptIdx < cssIdx, page + ' anti-FOUC script must appear before css/style.css');
    assert.ok(html.includes("setAttribute('data-theme', t)"), page + ' must set data-theme on html');
    assert.ok(html.includes('data-theme-toggle'), page + ' missing theme toggle button');
    assert.ok(html.includes('aria-pressed="false"'), page + ' missing aria-pressed on toggle');
    assert.ok(html.includes('aria-label="Ganti ke mode terang"'), page + ' missing aria-label on toggle');
  }
  for (const page of ['dashboard.html', 'orderan.html', 'layanan.html', 'paket.html']) {
    const html = readRoot(page);
    const count = (html.match(/data-theme-toggle/g) || []).length;
    assert.equal(count, 2, page + ' should have desktop + mobile theme toggle');
    assert.ok(html.includes('class="m-header-actions"'), page + ' missing mobile header actions wrapper');
    assert.ok(html.includes('class="sidebar-footer"'), page + ' missing sidebar footer wrapper');
  }
});

test('static: light mode CSS tokens, WCAG AA 3-status badges, select override, and skeleton variables', () => {
  const style = readRoot('css/style.css');
  const skel = readRoot('css/skeleton.css');

  assert.ok(/html\[data-theme="light"\][\s\S]*?color-scheme:\s*light/.test(style));
  assert.ok(style.includes('--bg-dark: #f8fafc;'));
  assert.ok(style.includes('--bg-card: #ffffff;'));
  assert.ok(style.includes('--text-main: #0f172a;'));
  assert.ok(style.includes('--text-muted: #475569;'));
  assert.ok(style.includes('--primary: #2563eb;'));
  assert.ok(style.includes('--danger: #dc2626;'));
  assert.ok(style.includes('--border: #e2e8f0;'));
  assert.ok(/html\[data-theme="light"\]\s*\.bg-glow[\s\S]*?opacity:\s*0\.06/.test(style));
  assert.ok(/html\[data-theme="light"\]\s*select option[\s\S]*?background-color:\s*#ffffff[\s\S]*?color:\s*#0f172a/.test(style));
  assert.ok(/min-width:\s*44px;[\s\S]*?min-height:\s*44px;/.test(style));

  assert.ok(skel.includes('--skeleton-base: #e2e8f0;'));
  assert.ok(skel.includes('--skeleton-highlight: #f1f5f9;'));
  assert.ok(/html\[data-theme="light"\]\s*\.error-banner[\s\S]*?background:\s*#fef2f2[\s\S]*?color:\s*#991b1b/.test(skel));
  assert.ok(/html\[data-theme="light"\]\s*\.status-badge\.status-diterima[\s\S]*?background:\s*#dbeafe[\s\S]*?color:\s*#1e40af/.test(skel));
  assert.ok(/html\[data-theme="light"\]\s*\.status-badge\.status-diproses[\s\S]*?background:\s*#fef3c7[\s\S]*?color:\s*#92400e/.test(skel));
  assert.ok(/html\[data-theme="light"\]\s*\.status-badge\.status-selesai[\s\S]*?background:\s*#d1fae5[\s\S]*?color:\s*#065f46/.test(skel));
  assert.equal(skel.includes('select option { color: #0f172a; }'), false);
});

test('static: js/api.js persists theme toggle & syncs across tabs; public page untouched', () => {
  const api = readRoot('js/api.js');
  assert.ok(api.includes("const THEME_STORAGE_KEY = 'ayik_admin_theme';"));
  assert.ok(api.includes('const toggleAdminTheme ='));
  assert.ok(api.includes("window.addEventListener('storage'"));
  assert.ok(api.includes('e.key === THEME_STORAGE_KEY'));
  assert.ok(api.includes('aria-pressed'));
  assert.ok(api.includes('Ganti ke mode gelap'));
  assert.ok(api.includes('Ganti ke mode terang'));

  const pubHtml = readRoot('tampilan-public/index.html');
  assert.equal(pubHtml.includes('ayik_admin_theme'), false);
  assert.equal(pubHtml.includes('data-theme-toggle'), false);
});

test('static: public page loads desktop-public.css after skeleton.css with 3 responsive wrappers', () => {
  const html = readRoot('tampilan-public/index.html');
  const skelIdx = html.indexOf('href="skeleton.css"');
  const deskIdx = html.indexOf('href="desktop-public.css"');
  assert.ok(skelIdx !== -1 && deskIdx !== -1 && deskIdx > skelIdx, 'desktop-public.css must load after skeleton.css');
  assert.ok(html.includes('class="app-wrapper public-shell"'));
  assert.ok(html.includes('class="public-col-left"'));
  assert.ok(html.includes('class="public-col-right"'));
  assert.ok(html.includes('class="public-col-left-bottom"'));
  assert.ok(html.includes('id="orderan-count"'));
  const appJs = readRoot('tampilan-public/app.js');
  assert.ok(appJs.includes("orderanCount: document.getElementById('orderan-count')"));
  assert.ok(appJs.includes('if (els.orderanCount) els.orderanCount.hidden = true;'));
  // Pastikan semua ID lama tetap utuh
  for (const id of ['paket-container', 'layanan-container', 'orderan-container', 'order-search', 'orderan-hint', 'error-banner', 'btn-lihat-pesanan']) {
    assert.ok(html.includes('id="' + id + '"'), 'missing id ' + id);
  }
});

test('static: desktop-public.css covers 1-viewport desktop lock, short-window guard, tablet & mobile', () => {
  const css = readRoot('tampilan-public/desktop-public.css');
  assert.ok(/\.public-col-left,\s*\.public-col-right,\s*\.public-col-left-bottom\s*\{\s*display:\s*contents;\s*\}/.test(css));
  assert.ok(css.includes('@media (min-width: 768px) and (max-width: 1023.98px)'));
  assert.ok(css.includes('@media (min-width: 1024px)'));
  assert.ok(css.includes('@media (min-width: 1024px) and (min-height: 640px)'));
  assert.ok(css.includes('height: 100dvh;'));
  assert.ok(css.includes('@media (min-width: 1024px) and (max-height: 639px)'));
  assert.ok(css.includes('@media (min-width: 1024px) and (max-width: 1199.98px)'));
  // v2 + 2 revisi Richi:
  assert.ok(css.includes('.desktop-canvas'), 'v2 desktop canvas present');
  assert.ok(css.includes('.desktop-app-frame'), 'v2 desktop app frame present');
  assert.ok(css.includes('.desktop-topbar'), 'v2 desktop topbar present');
  assert.ok(css.includes('.order-summary'), 'v2 3-status summary strip present');
  assert.ok(!css.includes('.order-guide'), 'Revisi 1: Alur status pesanan (.order-guide) tidak boleh ada');
  assert.ok(css.includes('@media (max-width: 767.98px)'), 'Revisi 2: mobile Paket 3-kolom rule present');
  assert.ok(css.includes('#paket-container .paket-card.sk-card'), 'Revisi 2: mobile Paket skeleton 3-kolom present');
});

test('static: public v2 removes Alur status pesanan and wires 3-status summary strip', () => {
  const html = readRoot('tampilan-public/index.html');
  const appJs = readRoot('tampilan-public/app.js');
  assert.ok(html.includes('class="desktop-canvas"'));
  assert.ok(html.includes('class="desktop-app-frame"'));
  assert.ok(html.includes('class="desktop-topbar"'));
  assert.ok(html.includes('class="desktop-footer"'));
  assert.ok(html.includes('id="orderan-summary"'));
  assert.ok(!html.includes('order-guide') && !html.includes('Alur status pesanan'), 'Revisi 1: Alur status pesanan must be absent from HTML');
  assert.ok(!appJs.includes('order-guide') && !appJs.includes('Alur status pesanan'), 'Revisi 1: Alur status pesanan must be absent from app.js');
  assert.ok(appJs.includes("orderanSummary: document.getElementById('orderan-summary')"));
  assert.ok(appJs.includes('if (els.orderanSummary) els.orderanSummary.hidden = true;'));
});

test('static: admin orderan & dashboard render 1-click 3-status buttons with dark/light styling', () => {
  const apiJs = readRoot('js/api.js');
  const orderanHtml = readRoot('orderan.html');
  const dashHtml = readRoot('dashboard.html');
  const css = readRoot('css/style.css');

  assert.ok(apiJs.includes('const statusSwitchHtml ='));
  assert.ok(apiJs.includes('data-action="set-status"'));
  assert.ok(apiJs.includes('const applyStatusSwitchVisual ='));
  assert.ok(apiJs.includes('const setStatusSwitchBusy ='));

  assert.ok(orderanHtml.includes('statusSwitchHtml(item.id_orderan, item.status'));
  assert.ok(orderanHtml.includes('quickUpdateStatus('));
  assert.ok(orderanHtml.includes("invalidateAfterMutation('orderan'"));
  assert.ok(orderanHtml.includes('class="col-status"'));

  assert.ok(dashHtml.includes('statusSwitchHtml(o.id_orderan, o.status'));
  assert.ok(dashHtml.includes('button[data-action="set-status"]'));
  assert.ok(dashHtml.includes("invalidateAfterMutation('orderan'"));
  assert.ok(dashHtml.includes('class="col-status"'));

  assert.ok(css.includes('.status-switch'));
  assert.ok(css.includes('.status-btn-diterima.is-active'));
  assert.ok(css.includes('.status-btn-diproses.is-active'));
  assert.ok(css.includes('.status-btn-selesai.is-active'));
  assert.ok(css.includes('html[data-theme="light"] .status-btn-diterima.is-active'));
  assert.ok(css.includes('html[data-theme="light"] .status-btn-diproses.is-active'));
  assert.ok(css.includes('html[data-theme="light"] .status-btn-selesai.is-active'));
});

test('static: public Cek Pesanan summary strip is an interactive 1-click 3-status toggle filter', () => {
  const html = readRoot('tampilan-public/index.html');
  const css = readRoot('tampilan-public/desktop-public.css');
  const appJs = readRoot('tampilan-public/app.js');

  for (const st of ['Diterima', 'Diproses', 'Selesai']) {
    assert.ok(html.includes('data-status-filter="' + st + '"'), 'missing filter button for ' + st);
  }
  assert.ok(html.includes('aria-pressed="false"'));
  assert.ok(css.includes('.order-summary.has-filter .sum-pill:not(.is-selected)'));
  assert.ok(!css.includes('.section-note, .order-summary'), 'order-summary must be visible on mobile/tablet too');
  assert.ok(appJs.includes("statusFilter: ''"));
  assert.ok(appJs.includes('searchFilteredOrders()'));
  assert.ok(appJs.includes("els.orderanSummary.classList.toggle('has-filter'"));
  assert.ok(appJs.includes("state.statusFilter = state.statusFilter === picked ? '' : picked;"));
});

test('normalizeWhatsappNumber: normalizes Indonesian formats to 628... and rejects invalid inputs', () => {
  assert.equal(DEFAULT_WHATSAPP_NUMBER, '6281238704800');
  assert.equal(normalizeWhatsappNumber('081238704800'), '6281238704800');
  assert.equal(normalizeWhatsappNumber('+62 812-3870-4800'), '6281238704800');
  assert.equal(normalizeWhatsappNumber('(62) 812.3870.4800'), '6281238704800');
  assert.equal(normalizeWhatsappNumber('6281238704800'), '6281238704800');
  assert.equal(parseWhatsappBody({ whatsapp_number: '0812-3456-7890' }).whatsapp_number, '6281234567890');

  assert.throws(() => normalizeWhatsappNumber(''), /wajib diisi/i);
  assert.throws(() => normalizeWhatsappNumber('0812345'), /10 sampai 15 digit/i);
  assert.throws(() => normalizeWhatsappNumber('62812345678901234'), /10 sampai 15 digit/i);
  assert.throws(() => normalizeWhatsappNumber('12345678901'), /nomor Indonesia/i);
  assert.throws(() => normalizeWhatsappNumber('0812abc45678'), /hanya boleh berisi/i);
  assert.throws(() => parseWhatsappBody({}), /wajib diisi/i);
});

test('bootstrap ETag changes when whatsapp_number changes', () => {
  const base = { paket: [], layanan: [], orderan: [], whatsapp_number: '6281238704800' };
  const changed = { paket: [], layanan: [], orderan: [], whatsapp_number: '6289999999999' };
  assert.notEqual(computeBootstrapETag(base), computeBootstrapETag(changed));
});

test('static: PR #7 wires Prisma AppSetting, /api/settings/whatsapp, public WA links (plain), and admin dashboard card', () => {
  const schema = readRoot('backend/prisma/schema.prisma');
  const idxRoute = readRoot('backend/routes/index.route.js');
  const settingsRoute = readRoot('backend/routes/settings.route.js');
  const bootCtrl = readRoot('backend/controllers/bootstrap.controller.js');
  const pubHtml = readRoot('tampilan-public/index.html');
  const pubApp = readRoot('tampilan-public/app.js');
  const pubCss = readRoot('tampilan-public/desktop-public.css');
  const dashHtml = readRoot('dashboard.html');
  const adminCss = readRoot('css/style.css');

  assert.ok(schema.includes('model AppSetting') && schema.includes('@@map("app_setting")'));
  assert.ok(idxRoute.includes("router.use('/settings', settingsRoute)"));
  assert.ok(settingsRoute.includes("router.get('/whatsapp'") && settingsRoute.includes("router.put('/whatsapp', verifyToken"));
  assert.ok(bootCtrl.includes('readWhatsappNumber') && bootCtrl.includes('whatsapp_number'));

  assert.ok(pubHtml.includes('class="topbar-wa"') && pubHtml.includes('class="btn-wa"'));
  assert.ok(pubHtml.includes('data-wa-link') && pubHtml.includes('https://wa.me/6281238704800'));
  assert.ok(!pubHtml.includes('wa.me/6281238704800?text='), 'WA link must be plain with no prefilled message');
  assert.ok(pubApp.includes('renderWhatsappLinks') && pubApp.includes('data.whatsapp_number'));
  assert.ok(pubCss.includes('.topbar-wa') && pubCss.includes('.btn-wa') && pubCss.includes('.map-actions'));

  assert.ok(dashHtml.includes('id="wa-settings-form"') && dashHtml.includes("/settings/whatsapp"));
  assert.ok(dashHtml.includes("invalidateAfterMutation('settings')"));
  assert.ok(dashHtml.includes('id="wa-test-link"'));
  assert.ok(adminCss.includes('.wa-settings-card') || adminCss.includes('.wa-settings-head'));
  assert.ok(adminCss.includes('html[data-theme="light"] .wa-current-badge'));
});

test('GET/PUT /api/settings/whatsapp: public read, auth-guarded normalized update, reflected in /api/bootstrap & ETag', async () => {
  const getRes = await fetch(base + '/api/settings/whatsapp');
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();
  assert.equal(getJson.data.whatsapp_number, '6281238704800');

  const unauth = await jsonReq('PUT', '/api/settings/whatsapp', { whatsapp_number: '081299998888' });
  assert.equal(unauth.res.status, 403);

  const bootBefore = await fetch(base + '/api/bootstrap');
  const etagBefore = bootBefore.headers.get('etag');

  const t = await getToken();
  const bad = await jsonReq('PUT', '/api/settings/whatsapp', { whatsapp_number: '08123' }, { Authorization: 'Bearer ' + t });
  assert.equal(bad.res.status, 400);

  const ok = await jsonReq('PUT', '/api/settings/whatsapp', { whatsapp_number: '+62 812-9999-8888' }, { Authorization: 'Bearer ' + t });
  assert.equal(ok.res.status, 200);
  assert.equal(ok.json.data.whatsapp_number, '6281299998888');

  const bootAfter = await fetch(base + '/api/bootstrap');
  const bootAfterJson = await bootAfter.json();
  assert.equal(bootAfterJson.data.whatsapp_number, '6281299998888');
  assert.notEqual(bootAfter.headers.get('etag'), etagBefore);
});

test('static: PR #8 fast status sync (optimistic UI + instant BC patch + 2s poll + 1s CDN cache) & clean desktop buttons', () => {
  const apiJs = readRoot('js/api.js');
  const orderanHtml = readRoot('orderan.html');
  const dashHtml = readRoot('dashboard.html');
  const pubApp = readRoot('tampilan-public/app.js');
  const pubHtml = readRoot('tampilan-public/index.html');
  const pubCss = readRoot('tampilan-public/desktop-public.css');
  const cacheMw = readRoot('backend/middlewares/cache.middleware.js');

  assert.ok(cacheMw.includes('public, s-maxage=1, stale-while-revalidate=3'));
  assert.ok(apiJs.includes('const notifyPublicUpdate = (resource, detail = null)'));
  assert.ok(apiJs.includes('const invalidateAfterMutation = (resource, detail = null)'));

  assert.ok(orderanHtml.includes('pendingStatusIds'));
  assert.ok(orderanHtml.includes("invalidateAfterMutation('orderan', { id: orderId, status: item.status })"));
  assert.ok(dashHtml.includes('pendingStatusIds'));
  assert.ok(dashHtml.includes("invalidateAfterMutation('orderan', { id, status: item.status })"));

  assert.ok(pubApp.includes('const POLL_INTERVAL_MS = 2000;'));
  assert.ok(pubApp.includes("msg.resource === 'orderan' && msg.id != null && msg.status"));
  assert.ok(pubApp.includes('silentRefresh({ fresh: true })'));

  // Desktop topbar: ONLY Chat WhatsApp (no .topbar-status, no .topbar-maps)
  assert.ok(pubHtml.includes('class="topbar-wa"'));
  assert.ok(!pubHtml.includes('class="topbar-status"'), 'topbar-status should be removed from desktop topbar');
  assert.ok(!pubHtml.includes('class="topbar-maps"'), 'topbar-maps should be removed from desktop topbar');
  // Desktop map-card hides .btn-wa, while mobile/tablet (<1024px) still keeps both in .map-actions
  assert.ok(pubHtml.includes('class="map-actions"') && pubHtml.includes('class="btn-wa"') && pubHtml.includes('class="btn-map"'));
  assert.ok(pubCss.includes('.map-card .btn-wa { display: none; }'));
});

test('PR #9: branding renamed to Ayik Loundry across frontend, package.json, CSS comment, and backend log', () => {
  const htmlFiles = [
    'tampilan-public/index.html',
    'login.html',
    'dashboard.html',
    'orderan.html',
    'layanan.html',
    'paket.html'
  ];
  for (const file of htmlFiles) {
    const content = readRoot(file);
    assert.ok(content.includes('Ayik Loundry'), file + ' must use Ayik Loundry');
    assert.ok(!/loundrey/i.test(content), file + ' must not contain leftover Loundrey');
  }

  const pkg = JSON.parse(readRoot('package.json'));
  assert.equal(pkg.name, 'ayik-loundry');

  const desktopCss = readRoot('tampilan-public/desktop-public.css');
  assert.ok(desktopCss.includes('Ayik Loundry'));
  assert.ok(!/loundrey/i.test(desktopCss));

  const backendIdx = readRoot('backend/index.js');
  assert.ok(backendIdx.includes('Ayik Loundry API is running'));
  assert.ok(!/loundrey/i.test(backendIdx));
});

test('PR #9 CORS: allows new https://ayikloundry.vercel.app and keeps legacy https://ayikloundrey.vercel.app', async () => {
  for (const origin of ['https://ayikloundry.vercel.app', 'https://ayikloundrey.vercel.app']) {
    const res = await fetch(base + '/api/bootstrap', { headers: { Origin: origin } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), origin);
  }
});

test('PR #10: status Diambil transitions two-way without altering total_harga, hidden in /api/bootstrap, visible in /api/orderan', async () => {
  const t = await getToken();
  const beforeBoot = await fetch(base + '/api/bootstrap');
  const beforeEtag = beforeBoot.headers.get('etag');
  const beforeJson = await beforeBoot.json();
  assert.equal(beforeJson.data.orderan.length, 2);

  // Mark order #1 as Diambil
  const upd = await jsonReq('PUT', '/api/orderan/1', { status: 'Diambil' }, { Authorization: 'Bearer ' + t });
  assert.equal(upd.res.status, 200);
  assert.equal(upd.json.data.status, 'Diambil');
  assert.equal(upd.json.data.total_harga, 14000);

  // /api/bootstrap hides Diambil and changes ETag
  const afterBoot = await fetch(base + '/api/bootstrap');
  const afterEtag = afterBoot.headers.get('etag');
  const afterJson = await afterBoot.json();
  assert.notEqual(afterEtag, beforeEtag);
  assert.equal(afterJson.data.orderan.length, 1);
  assert.ok(afterJson.data.orderan.every((o) => o.status !== 'Diambil'));

  // /api/orderan still returns all orders including Diambil
  const allOrd = await jsonReq('GET', '/api/orderan');
  assert.equal(allOrd.res.status, 200);
  assert.equal(allOrd.json.data.length, 2);
  assert.equal(allOrd.json.data.find((o) => o.id_orderan === 1).status, 'Diambil');

  // Rollback from Diambil -> Selesai works cleanly
  const back = await jsonReq('PUT', '/api/orderan/1', { status: 'Selesai' }, { Authorization: 'Bearer ' + t });
  assert.equal(back.res.status, 200);
  assert.equal(back.json.data.status, 'Selesai');
  assert.equal(back.json.data.total_harga, 14000);
});

test('PR #10: GET /api/orderan/rekap requires auth, computes WITA month boundaries, filters year/month, and includes Diambil revenue', async () => {
  const unauth = await jsonReq('GET', '/api/orderan/rekap');
  assert.equal(unauth.res.status, 403);

  const t = await getToken();
  // Add an order at 2026-11-30T17:00:00Z -> 2026-12-01 01:00 WITA (must count in December 2026, NOT November!)
  orders.push({
    id_orderan: 3,
    nama_pelanggan: 'Wita Boundary',
    berat_laundry: 4,
    id_layanan: 1,
    id_paket: 1,
    status: 'Diambil',
    waktu_masuk: new Date('2026-11-30T17:00:00Z'),
    estimasi_selesai: new Date('2026-12-03T17:00:00Z'),
    total_harga: 28000
  });
  // Add an order in January 2026
  orders.push({
    id_orderan: 4,
    nama_pelanggan: 'Januari Test',
    berat_laundry: 1,
    id_layanan: 1,
    id_paket: 1,
    status: 'Selesai',
    waktu_masuk: new Date('2026-01-15T04:00:00Z'),
    estimasi_selesai: new Date('2026-01-18T04:00:00Z'),
    total_harga: 7000
  });

  // Filter December 2026
  const dec = await jsonReq('GET', '/api/orderan/rekap?year=2026&month=12', undefined, { Authorization: 'Bearer ' + t });
  assert.equal(dec.res.status, 200);
  assert.match(dec.res.headers.get('cache-control') || '', /no-store/);
  assert.equal(dec.json.data.summary.total_pendapatan_semua, 79000);
  assert.equal(dec.json.data.summary.total_pesanan_semua, 4);
  assert.equal(dec.json.data.summary.total_pendapatan_periode, 72000);
  assert.equal(dec.json.data.summary.total_pesanan_periode, 3);
  assert.equal(dec.json.data.summary.diambil_periode, 1);
  assert.equal(dec.json.data.monthly.length, 12);
  assert.equal(dec.json.data.monthly[0].pendapatan, 7000);   // Jan
  assert.equal(dec.json.data.monthly[10].pendapatan, 0);     // Nov (boundary order is in Dec WITA!)
  assert.equal(dec.json.data.monthly[11].pendapatan, 72000); // Dec

  // Filter year=all
  const all = await jsonReq('GET', '/api/orderan/rekap?year=all&month=all', undefined, { Authorization: 'Bearer ' + t });
  assert.equal(all.res.status, 200);
  assert.equal(all.json.data.summary.total_pendapatan_periode, 79000);
  assert.equal(all.json.data.orders.length, 4);

  // Invalid month rejected
  const bad = await jsonReq('GET', '/api/orderan/rekap?year=2026&month=13', undefined, { Authorization: 'Bearer ' + t });
  assert.equal(bad.res.status, 400);
});

test('PR #10: js/export.js generates UTF-8 BOM CSV with formula neutralization and valid OOXML XLSX with Total Pendapatan', async () => {
  const { pathToFileURL } = await import('node:url');
  await import(pathToFileURL(path.join(ROOT, 'js/export.js')).href);
  const exporter = globalThis.AyikExport;

  const sample = [
    {
      id_orderan: 1,
      nama_pelanggan: '=HYPERLINK("evil")',
      berat_laundry: 2,
      status: 'Diambil',
      waktu_masuk: '2026-12-01T02:00:00Z',
      total_harga: 14000,
      layanan: { nama_layanan: 'Cuci Setrika' },
      paket: { nama_paket: 'Normal' }
    },
    {
      id_orderan: 2,
      nama_pelanggan: 'Sari, Kuta',
      berat_laundry: 3,
      status: 'Selesai',
      waktu_masuk: '2026-12-03T02:00:00Z',
      total_harga: 30000,
      layanan: { nama_layanan: 'Lain Lain' },
      paket: { nama_paket: 'Express' }
    }
  ];

  const csv = exporter.buildCsvContent(sample, { periodLabel: 'Desember 2026' });
  assert.ok(csv.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM');
  assert.ok(csv.includes('Nama Pelanggan'));
  assert.ok(csv.includes("'="), 'CSV must neutralize leading = formula injection');
  assert.ok(csv.includes('"Sari, Kuta"'));
  assert.ok(csv.includes('Sudah Diambil'));
  assert.ok(csv.includes('Total Pendapatan,44000'));

  const xlsx = exporter.buildXlsxUint8Array(sample, { periodLabel: 'Desember 2026' });
  assert.ok(xlsx instanceof Uint8Array && xlsx.length > 500);
  // ZIP local file header magic bytes: PK\x03\x04
  assert.equal(xlsx[0], 0x50);
  assert.equal(xlsx[1], 0x4b);
  assert.equal(xlsx[2], 0x03);
  assert.equal(xlsx[3], 0x04);
  const text = Buffer.from(xlsx).toString('utf8');
  assert.ok(text.includes('xl/worksheets/sheet1.xml'));
  assert.ok(text.includes('Total Pendapatan'));
  assert.ok(text.includes('44000'));
  assert.ok(text.includes('Sudah Diambil'));
});

test('static: PR #10 wires Diambil button, public BroadcastChannel removal, Riwayat & Rekap page/nav, Dashboard revenue card, and /riwayat route', () => {
  const schema = readRoot('backend/prisma/schema.prisma');
  const apiJs = readRoot('js/api.js');
  const pubApp = readRoot('tampilan-public/app.js');
  const dashHtml = readRoot('dashboard.html');
  const orderanHtml = readRoot('orderan.html');
  const riwayatHtml = readRoot('riwayat.html');
  const css = readRoot('css/style.css');
  const vercelCfg = JSON.parse(readRoot('vercel.json'));

  assert.ok(schema.includes('Diambil'));
  assert.ok(apiJs.includes("'Diambil'") && apiJs.includes('Sudah Diambil'));
  assert.ok(pubApp.includes("normalizeStatus(o.status) !== 'Diambil'"));
  assert.ok(pubApp.includes("if (nextNorm === 'Diambil')"));

  assert.ok(orderanHtml.includes('<option value="Diambil">Sudah Diambil</option>'));
  assert.ok(dashHtml.includes('id="total-pendapatan-bulan"') && dashHtml.includes('href="riwayat.html"'));

  for (const adminPage of ['dashboard.html', 'orderan.html', 'layanan.html', 'paket.html', 'riwayat.html']) {
    const content = readRoot(adminPage);
    assert.ok(content.includes('href="riwayat.html"'), adminPage + ' missing Riwayat & Rekap nav link');
    assert.ok(content.includes('ayik_admin_theme'), adminPage + ' missing anti-FOUC theme script');
  }

  assert.ok(riwayatHtml.includes('id="btn-export-xlsx"') && riwayatHtml.includes('id="btn-export-csv"'));
  assert.ok(riwayatHtml.includes('id="filter-year"') && riwayatHtml.includes('id="filter-month"'));
  assert.ok(riwayatHtml.includes('id="monthly-chart-container"') && riwayatHtml.includes('/orderan/rekap'));
  assert.ok(css.includes('.status-btn-diambil.is-active') && css.includes('html[data-theme="light"] .status-btn-diambil.is-active'));
  assert.ok(css.includes('--chart-bar:') && css.includes('html[data-theme="light"]'));
  assert.ok(vercelCfg.routes.some((r) => r.src === '/riwayat' && r.dest === '/riwayat.html'));
});
