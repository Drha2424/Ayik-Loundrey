const API_URL = window.location.origin.includes('http') && !window.location.origin.includes('localhost')
  ? '/api'
  : 'http://localhost:3000/api';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const refreshIcons = () => {
    if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
};

const formatRupiah = (value) => 'Rp ' + (Number(value) || 0).toLocaleString('id-ID');

// 3 tahap status: Diterima, Diproses, Selesai. Status lama (Dicuci/Disetrika/Siap Diambil) -> Diproses.
const LEGACY_IN_PROGRESS = ['Dicuci', 'Disetrika', 'Siap Diambil', 'Siap_Diambil', 'SiapDiambil'];
const normalizeStatus = (status) => {
    const s = String(status ?? '');
    return LEGACY_IN_PROGRESS.includes(s) ? 'Diproses' : s;
};

const STATUS_UI = {
    'Diterima': { cls: 'status-diterima', label: 'Diterima', icon: 'inbox' },
    'Diproses': { cls: 'status-diproses', label: 'Diproses', icon: 'loader' },
    'Selesai': { cls: 'status-selesai', label: 'Selesai', icon: 'check-circle' }
};

const statusMeta = (status) => {
    const key = normalizeStatus(status);
    return STATUS_UI[key] || { cls: 'status-diproses', label: key || 'Diproses', icon: 'loader' };
};

// ---------------------------------------------------------------------------
// localStorage instant cache (berversi)
// ---------------------------------------------------------------------------
const CACHE_KEY = 'ayik_cache_v1_bootstrap';

const readCache = () => {
    try {
        const raw = localStorage.getItem(CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && parsed.data ? parsed.data : null;
    } catch (e) {
        return null;
    }
};

const writeCache = (data) => {
    try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ data, savedAt: Date.now() }));
    } catch (e) { /* abaikan */ }
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const DEFAULT_WA_NUMBER = '6281238704800';

const state = {
    paket: [],
    layanan: [],
    orderan: [],
    whatsapp_number: DEFAULT_WA_NUMBER,
    search: '',
    statusFilter: '',
    loaded: false
};

const els = {
    paket: document.getElementById('paket-container'),
    layanan: document.getElementById('layanan-container'),
    orderan: document.getElementById('orderan-container'),
    error: document.getElementById('error-banner'),
    search: document.getElementById('order-search'),
    hint: document.getElementById('orderan-hint'),
    orderanCount: document.getElementById('orderan-count'),
    orderanSummary: document.getElementById('orderan-summary')
};

// ---------------------------------------------------------------------------
// Skeletons (ditampilkan hanya jika belum ada data cache)
// ---------------------------------------------------------------------------
const skeletonPaket = () => Array.from({ length: 3 }).map(() =>
    '<div class="paket-card sk-card" aria-hidden="true">' +
        '<div class="icon-wrapper"><span class="sk sk-circle sk-paket-icon"></span></div>' +
        '<span class="sk sk-paket-name"></span>' +
        '<span class="sk sk-pill sk-paket-duration"></span>' +
    '</div>').join('');

const skeletonLayanan = () => Array.from({ length: 3 }).map(() =>
    '<div class="layanan-card sk-card" aria-hidden="true">' +
        '<div class="layanan-icon-wrapper"><span class="sk sk-layanan-icon"></span></div>' +
        '<div class="layanan-info" style="width:100%">' +
            '<span class="sk sk-layanan-name"></span>' +
            '<span class="sk sk-layanan-price"></span>' +
        '</div>' +
    '</div>').join('');

const skeletonOrderan = () => Array.from({ length: 4 }).map(() =>
    '<div class="order-card sk-card" aria-hidden="true">' +
        '<span class="sk sk-circle sk-order-icon"></span>' +
        '<div class="order-content">' +
            '<span class="sk sk-order-status"></span>' +
            '<span class="sk sk-order-name"></span>' +
            '<span class="sk sk-order-detail"></span>' +
            '<span class="sk sk-order-date"></span>' +
        '</div>' +
        '<span class="sk sk-order-price"></span>' +
    '</div>').join('');

const showSkeletons = () => {
    els.paket.innerHTML = skeletonPaket();
    els.layanan.innerHTML = skeletonLayanan();
    els.orderan.innerHTML = skeletonOrderan();
    [els.paket, els.layanan, els.orderan].forEach((el) => {
        el.setAttribute('aria-busy', 'true');
        el.classList.add('skeleton');
    });
    els.orderan.classList.remove('order-list-scroll');
    const shell = els.orderan.closest('.order-scroll-shell');
    if (shell) shell.classList.add('is-short');
    if (els.hint) els.hint.hidden = true;
};

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------
const stateBoxHtml = (kind, icon, title, text, role) =>
    '<div class="state-box ' + kind + '" role="' + role + '">' +
        '<div class="state-icon"><i data-lucide="' + icon + '" aria-hidden="true"></i></div>' +
        '<h3>' + escapeHtml(title) + '</h3>' +
        (text ? '<p>' + escapeHtml(text) + '</p>' : '') +
    '</div>';

const emptyHtml = (text) => stateBoxHtml('state-empty', 'inbox', text, '', 'status');

const paketImage = (nama) => {
    const n = String(nama ?? '').toLowerCase();
    if (n.includes('super express')) return 'asset-logo/se vektor.webp';
    if (n.includes('express')) return 'asset-logo/e vektor.webp';
    if (n.includes('normal')) return 'asset-logo/n vektor.webp';
    return '';
};

const layananImage = (nama) => {
    const n = String(nama ?? '').toLowerCase();
    if (n.includes('cuci setrika')) return 'asset-logo/baju vektor.webp';
    if (n.includes('setrika')) return 'asset-logo/setrika vektor.webp';
    if (n.includes('lain')) return 'asset-logo/boneka vektor.webp';
    return '';
};

const imgHtml = (src, size) => src
    ? '<img src="' + escapeHtml(src) + '" alt="" loading="lazy" decoding="async" style="width: ' + size + 'px; height: ' + size + 'px; object-fit: contain;">'
    : '<i data-lucide="package"></i>';

function renderPaket() {
    if (!state.paket.length) {
        els.paket.innerHTML = emptyHtml('Belum ada paket');
        return;
    }
    els.paket.innerHTML = state.paket.map((p) =>
        '<div class="paket-card">' +
            '<div class="icon-wrapper">' + imgHtml(paketImage(p.nama_paket), 32) + '</div>' +
            '<div class="paket-name">' + escapeHtml(p.nama_paket) + '</div>' +
            '<div class="paket-duration">' + escapeHtml(p.durasi_jam) + ' Jam</div>' +
        '</div>').join('');
}

function renderLayanan() {
    if (!state.layanan.length) {
        els.layanan.innerHTML = emptyHtml('Belum ada layanan');
        return;
    }
    els.layanan.innerHTML = state.layanan.map((l) => {
        const unit = String(l.nama_layanan ?? '').toLowerCase() === 'lain lain' ? 'pcs' : 'kg';
        return '<div class="layanan-card">' +
            '<div class="layanan-icon-wrapper">' + imgHtml(layananImage(l.nama_layanan), 28) + '</div>' +
            '<div class="layanan-info">' +
                '<h4>' + escapeHtml(l.nama_layanan) + '</h4>' +
                '<p>' + escapeHtml(formatRupiah(l.harga_per_kg)) + ' <span>/' + unit + '</span></p>' +
            '</div>' +
        '</div>';
    }).join('');
}

const orderCode = (o) => '#' + String(o.id_orderan ?? '');

function searchFilteredOrders() {
    const q = state.search.trim().toLowerCase();
    const list = [...state.orderan].sort((a, b) => new Date(b.waktu_masuk) - new Date(a.waktu_masuk) || (b.id_orderan - a.id_orderan));
    if (!q) return list;
    const qCode = q.replace(/^#/, '');
    return list.filter((o) =>
        String(o.nama_pelanggan ?? '').toLowerCase().includes(q) ||
        (qCode !== '' && String(o.id_orderan ?? '').includes(qCode))
    );
}

function filteredOrders() {
    const searched = searchFilteredOrders();
    if (!state.statusFilter) return searched;
    return searched.filter((o) => normalizeStatus(o.status) === state.statusFilter);
}

function renderOrderan() {
    const searched = searchFilteredOrders();
    const orders = filteredOrders();
    if (els.orderanCount) {
        els.orderanCount.textContent = orders.length + ' pesanan';
        els.orderanCount.hidden = false;
    }
    if (els.orderanSummary) {
        const counts = { diterima: 0, diproses: 0, selesai: 0 };
        searched.forEach((o) => {
            const st = normalizeStatus(o.status).toLowerCase();
            if (Object.prototype.hasOwnProperty.call(counts, st)) counts[st] += 1;
        });
        els.orderanSummary.classList.remove('skeleton');
        els.orderanSummary.classList.toggle('has-filter', Boolean(state.statusFilter));
        els.orderanSummary.hidden = false;
        Object.keys(counts).forEach((key) => {
            const slot = els.orderanSummary.querySelector('[data-summary-count="' + key + '"]');
            if (slot) slot.textContent = String(counts[key]);
        });
        els.orderanSummary.querySelectorAll('button[data-status-filter]').forEach((btn) => {
            const selected = state.statusFilter === btn.dataset.statusFilter;
            btn.classList.toggle('is-selected', selected);
            btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
        });
    }
    if (!orders.length) {
        if (state.statusFilter) {
            const extra = state.search.trim() ? ' untuk "' + state.search.trim() + '"' : '';
            els.orderan.innerHTML = stateBoxHtml('state-search', 'search-x', 'Tidak ada pesanan ' + state.statusFilter, 'Belum ada pesanan berstatus "' + state.statusFilter + '"' + extra + '. Klik lagi tombol "' + state.statusFilter + '" untuk melihat semua status.', 'status');
        } else {
            els.orderan.innerHTML = state.search
                ? stateBoxHtml('state-search', 'search-x', 'Pesanan tidak ditemukan', 'Tidak ada pesanan dengan nama atau kode "' + state.search.trim() + '". Coba kata kunci lain.', 'status')
                : stateBoxHtml('state-empty', 'clipboard-list', 'Belum ada pesanan', 'Pesanan yang sudah masuk akan muncul di sini.', 'status');
        }
        syncOrderScroll();
        return;
    }

    els.orderan.innerHTML = orders.map((o) => {
        const meta = statusMeta(o.status);
        const label = normalizeStatus(o.status);
        const layananNama = o.layanan ? String(o.layanan.nama_layanan ?? '') : '';
        const unit = layananNama.toLowerCase() === 'lain lain' ? 'Pcs' : 'Kg';
        const d = new Date(o.waktu_masuk);
        const date = Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

        return '<article class="order-card ' + meta.cls + '">' +
            '<div class="order-img"><i data-lucide="' + meta.icon + '" aria-hidden="true"></i></div>' +
            '<div class="order-content">' +
                '<div class="order-status"><i data-lucide="' + meta.icon + '" aria-hidden="true"></i> ' + escapeHtml(meta.label || label) + '</div>' +
                '<div class="order-name">' + escapeHtml(o.nama_pelanggan) + '</div>' +
                '<div class="order-detail"><span class="order-code">' + escapeHtml(orderCode(o)) + '</span> • ' + escapeHtml(o.berat_laundry) + ' ' + unit + ' • ' + escapeHtml(layananNama) + '</div>' +
                '<div class="order-date"><i data-lucide="calendar" style="width:12px;height:12px"></i> ' + escapeHtml(date) + '</div>' +
            '</div>' +
            '<div class="order-price">' + escapeHtml(formatRupiah(o.total_harga)) + '</div>' +
        '</article>';
    }).join('');
    syncOrderScroll();
}

// Scrollbar kustom + petunjuk (DESIGN_SPEC §4)
function syncOrderScroll() {
    const list = els.orderan;
    const shell = list.closest('.order-scroll-shell');
    if (!shell) return;
    const thumb = shell.querySelector('.order-scrollbar-thumb');
    const hint = els.hint;
    if (list.classList.contains('skeleton') || list.querySelector('.state-box')) {
        shell.classList.add('is-short');
        shell.classList.remove('is-end');
        if (hint) hint.hidden = true;
        return;
    }
    const short = list.scrollHeight <= list.clientHeight + 1;
    const end = list.scrollTop + list.clientHeight >= list.scrollHeight - 2;
    shell.classList.toggle('is-short', short);
    shell.classList.toggle('is-end', end);
    if (thumb) {
        const ratio = list.scrollHeight ? list.clientHeight / list.scrollHeight : 1;
        const h = Math.max(ratio * 100, 12);
        thumb.style.height = h + '%';
        const maxTop = 100 - h;
        const progress = short ? 0 : list.scrollTop / (list.scrollHeight - list.clientHeight);
        thumb.style.top = (progress * maxTop) + '%';
    }
    if (hint) {
        const n = list.querySelectorAll('.order-card').length;
        hint.textContent = short
            ? 'Menampilkan ' + n + ' orderan'
            : 'Menampilkan ' + n + ' orderan · Scroll untuk melihat lainnya';
        hint.hidden = n === 0;
    }
}

function renderWhatsappLinks() {
    const num = /^\d{10,15}$/.test(String(state.whatsapp_number || ''))
        ? String(state.whatsapp_number)
        : DEFAULT_WA_NUMBER;
    const href = 'https://wa.me/' + num;
    document.querySelectorAll('a[data-wa-link]').forEach((a) => {
        a.setAttribute('href', href);
    });
}

function renderAll() {
    renderPaket();
    renderLayanan();
    renderOrderan();
    renderWhatsappLinks();
    [els.paket, els.layanan].forEach((el) => {
        el.removeAttribute('aria-busy');
        el.classList.remove('skeleton');
    });
    els.orderan.removeAttribute('aria-busy');
    els.orderan.classList.remove('skeleton');
    els.orderan.classList.add('order-list-scroll');
    document.querySelectorAll('p[role="status"].sr-only').forEach((p) => { p.hidden = true; });
    syncOrderScroll();
    refreshIcons();
}

function applyData(data) {
    state.paket = Array.isArray(data.paket) ? data.paket : [];
    state.layanan = Array.isArray(data.layanan) ? data.layanan : [];
    state.orderan = Array.isArray(data.orderan) ? data.orderan.filter((o) => normalizeStatus(o.status) !== 'Diambil') : [];
    state.whatsapp_number = typeof data.whatsapp_number === 'string' && /^\d{10,15}$/.test(data.whatsapp_number)
        ? data.whatsapp_number
        : DEFAULT_WA_NUMBER;
    state.loaded = true;
    // Pertahankan posisi scroll daftar orderan & isi kotak pencarian saat data diperbarui otomatis.
    // renderOrderan() memakai state.search, jadi filter pencarian yang aktif tetap diterapkan.
    const prevScroll = els.orderan.scrollTop;
    renderAll();
    if (prevScroll) {
        els.orderan.scrollTop = prevScroll;
        syncOrderScroll();
    }
}

// ---------------------------------------------------------------------------
// Error banner + retry
// ---------------------------------------------------------------------------
const makeRetryButton = () => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-retry';
    btn.innerHTML = '<i data-lucide="refresh-cw" aria-hidden="true"></i> Coba Lagi';
    btn.addEventListener('click', () => {
        btn.disabled = true;
        btn.textContent = 'Memuat...';
        if (!state.loaded) showSkeletons();
        loadData();
    });
    return btn;
};

// stale=true: data cache masih tampil, tampilkan banner tipis. stale=false: state error penuh di kontainer pesanan.
function showError(message, stale) {
    if (stale) {
        if (!els.error) return;
        els.error.innerHTML = '';
        const text = document.createElement('span');
        text.textContent = message;
        els.error.appendChild(text);
        els.error.appendChild(makeRetryButton());
        els.error.hidden = false;
        refreshIcons();
        return;
    }
    hideError();
    const box = document.createElement('div');
    box.className = 'state-box state-error';
    box.setAttribute('role', 'alert');
    const icon = document.createElement('div');
    icon.className = 'state-icon';
    icon.innerHTML = '<i data-lucide="wifi-off" aria-hidden="true"></i>';
    const h = document.createElement('h3');
    h.textContent = 'Gagal memuat data orderan';
    const p = document.createElement('p');
    p.textContent = 'Periksa koneksi internet kamu, lalu coba lagi.';
    box.appendChild(icon);
    box.appendChild(h);
    box.appendChild(p);
    box.appendChild(makeRetryButton());
    els.orderan.innerHTML = '';
    els.orderan.appendChild(box);
    syncOrderScroll();
    refreshIcons();
}

function hideError() {
    if (!els.error) return;
    els.error.innerHTML = '';
    els.error.hidden = true;
}

// ---------------------------------------------------------------------------
// Load: cache instan -> refresh background senyap (polling + sinkronisasi admin)
// ---------------------------------------------------------------------------
const SYNC_CHANNEL = 'ayik_loundrey_updates';
const DATA_VERSION_KEY = 'ayik_data_version';
const POLL_INTERVAL_MS = 2000;
const MIN_TRIGGER_GAP_MS = 1500;

let inflight = null;
let pendingFresh = null; // null = tidak ada antrean; true/false = antrean refresh (fresh digabung)
let lastEtag = null;
let lastTriggerAt = 0;

const fingerprint = (data) => {
    try { return JSON.stringify(data); } catch (e) { return null; }
};

async function fetchBootstrap(fresh) {
    const headers = { 'Accept': 'application/json' };
    // fresh=1 melewati cache CDN 5 detik sehingga selalu membaca data terbaru dari origin
    if (lastEtag) headers['If-None-Match'] = lastEtag;
    const response = await fetch(API_URL + '/bootstrap' + (fresh ? '?fresh=1' : ''), {
        headers,
        cache: 'no-cache'
    });
    if (response.status === 304) return { notModified: true };
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const json = await response.json();
    if (!json || json.status !== 'success' || !json.data) throw new Error('Respons tidak valid');
    return { notModified: false, data: json.data, etag: response.headers.get('ETag') };
}

async function runLoad(fresh) {
    try {
        const result = await fetchBootstrap(fresh);
        if (result.notModified) {
            hideError();
            return;
        }
        if (result.etag) lastEtag = result.etag;

        const fp = fingerprint(result.data);
        // Data identik dengan yang sedang tampil -> jangan render ulang DOM (tanpa skeleton, tanpa lompatan scroll)
        const sameAsShown = state.loaded && fp !== null &&
            fp === fingerprint({ paket: state.paket, layanan: state.layanan, orderan: state.orderan, whatsapp_number: state.whatsapp_number });
        writeCache(result.data);
        if (!sameAsShown) applyData(result.data);
        hideError();
    } catch (err) {
        console.error('Gagal memuat data:', err);
        if (!state.loaded) {
            [els.paket, els.layanan, els.orderan].forEach((el) => {
                el.innerHTML = emptyHtml('Data gagal dimuat');
                el.removeAttribute('aria-busy');
            });
            if (els.orderanCount) els.orderanCount.hidden = true;
            if (els.orderanSummary) els.orderanSummary.hidden = true;
            showError('Gagal memuat data. Periksa koneksi Anda lalu coba lagi.', false);
        } else {
            showError('Tidak dapat memperbarui data. Menampilkan data terakhir yang tersimpan.', true);
        }
    }
}

// Anti-tumpang-tindih: jika masih ada request berjalan, antrekan satu refresh berikutnya.
function loadData(options = {}) {
    const fresh = Boolean(options.fresh);
    if (inflight) {
        pendingFresh = pendingFresh === null ? fresh : (pendingFresh || fresh);
        return inflight;
    }
    inflight = (async () => {
        let nextFresh = fresh;
        try {
            for (;;) {
                await runLoad(nextFresh);
                if (pendingFresh === null) break;
                nextFresh = pendingFresh;
                pendingFresh = null;
            }
        } finally {
            inflight = null;
        }
    })();
    return inflight;
}

// Refresh senyap: tidak pernah menampilkan skeleton (skeleton hanya saat belum ada data sama sekali).
function silentRefresh(options = {}) {
    lastTriggerAt = Date.now();
    return loadData(options);
}

// Pemicu fokus/visibilitas/online: beri jeda minimal agar tidak dobel dengan polling.
function throttledRefresh() {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - lastTriggerAt < MIN_TRIGGER_GAP_MS) return;
    silentRefresh();
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
refreshIcons();

const cached = readCache();
if (cached) {
    applyData(cached);
} else {
    showSkeletons();
}

if (els.orderanSummary) {
    els.orderanSummary.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-status-filter]');
        if (!btn || !state.loaded) return;
        const picked = btn.dataset.statusFilter;
        state.statusFilter = state.statusFilter === picked ? '' : picked;
        els.orderan.scrollTop = 0;
        renderOrderan();
        refreshIcons();
    });
}

if (els.search) {
    els.search.addEventListener('input', (e) => {
        state.search = e.target.value;
        if (state.loaded) renderOrderan();
        refreshIcons();
    });
}

const heroBtn = document.getElementById('btn-lihat-pesanan');
if (heroBtn) {
    heroBtn.addEventListener('click', () => {
        const target = document.getElementById('cek-pesanan');
        if (target) target.scrollIntoView({ behavior: 'smooth' });
    });
}

els.orderan.addEventListener('scroll', syncOrderScroll, { passive: true });
window.addEventListener('resize', syncOrderScroll);

silentRefresh();

// Polling ringan tiap 2 detik, hanya saat tab terlihat (hemat bandwidth via If-None-Match / 304)
setInterval(() => {
    if (document.visibilityState === 'visible') silentRefresh();
}, POLL_INTERVAL_MS);

// Refresh langsung saat tab kembali aktif / jendela fokus / koneksi kembali online
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') throttledRefresh();
});
window.addEventListener('focus', throttledRefresh);
window.addEventListener('online', throttledRefresh);

// Sinkronisasi instan dari dashboard admin di perangkat yang sama
const onAdminMutation = (event) => {
    const msg = event && event.data ? event.data : null;
    if (msg && msg.resource === 'orderan' && msg.id != null && msg.status && state.loaded) {
        const nextNorm = normalizeStatus(msg.status);
        const idx = state.orderan.findIndex((o) => Number(o.id_orderan) === Number(msg.id));
        if (idx !== -1) {
            const prevScroll = els.orderan.scrollTop;
            if (nextNorm === 'Diambil') {
                state.orderan.splice(idx, 1);
            } else if (normalizeStatus(state.orderan[idx].status) !== nextNorm) {
                state.orderan[idx].status = msg.status;
            }
            renderOrderan();
            refreshIcons();
            if (prevScroll) {
                els.orderan.scrollTop = prevScroll;
                syncOrderScroll();
            }
        }
    }
    // ?fresh=1 agar bypass cache CDN dan menyinkronkan data penuh dari server
    silentRefresh({ fresh: true });
};

if (typeof BroadcastChannel === 'function') {
    try {
        const syncChannel = new BroadcastChannel(SYNC_CHANNEL);
        syncChannel.addEventListener('message', onAdminMutation);
    } catch (e) { /* abaikan */ }
}

window.addEventListener('storage', (e) => {
    if (e.key === DATA_VERSION_KEY && e.newValue) onAdminMutation();
});
