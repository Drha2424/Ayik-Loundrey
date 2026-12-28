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

const normalizeStatus = (status) => (status === 'Siap_Diambil' ? 'Siap Diambil' : String(status ?? ''));

// Pemetaan status sesuai DESIGN_SPEC §5 (data lama 'Diproses' punya badge sendiri)
const STATUS_UI = {
    'Diterima': { cls: 'status-diterima', label: 'Diterima', icon: 'inbox' },
    'Dicuci': { cls: 'status-dicuci', label: 'Dicuci', icon: 'droplets' },
    'Disetrika': { cls: 'status-disetrika', label: 'Disetrika', icon: 'shirt' },
    'Siap Diambil': { cls: 'status-siap', label: 'Siap Diambil', icon: 'package-check' },
    'SiapDiambil': { cls: 'status-siap', label: 'Siap Diambil', icon: 'package-check' },
    'Selesai': { cls: 'status-selesai', label: 'Selesai', icon: 'check-circle' },
    'Diproses': { cls: 'status-diproses', label: 'Diproses', icon: 'loader' }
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
const state = {
    paket: [],
    layanan: [],
    orderan: [],
    search: '',
    loaded: false
};

const els = {
    paket: document.getElementById('paket-container'),
    layanan: document.getElementById('layanan-container'),
    orderan: document.getElementById('orderan-container'),
    error: document.getElementById('error-banner'),
    search: document.getElementById('order-search'),
    hint: document.getElementById('orderan-hint')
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

function filteredOrders() {
    const q = state.search.trim().toLowerCase();
    const list = [...state.orderan].sort((a, b) => new Date(b.waktu_masuk) - new Date(a.waktu_masuk) || (b.id_orderan - a.id_orderan));
    if (!q) return list;
    const qCode = q.replace(/^#/, '');
    return list.filter((o) =>
        String(o.nama_pelanggan ?? '').toLowerCase().includes(q) ||
        (qCode !== '' && String(o.id_orderan ?? '').includes(qCode))
    );
}

function renderOrderan() {
    const orders = filteredOrders();
    if (!orders.length) {
        els.orderan.innerHTML = state.search
            ? stateBoxHtml('state-search', 'search-x', 'Pesanan tidak ditemukan', 'Tidak ada pesanan dengan nama atau kode "' + state.search.trim() + '". Coba kata kunci lain.', 'status')
            : stateBoxHtml('state-empty', 'clipboard-list', 'Belum ada pesanan', 'Pesanan yang sudah masuk akan muncul di sini.', 'status');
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
            '<div class="order-price">' + escapeHtml(formatRupiah(o.total_harga)) + ' <i data-lucide="chevron-right" style="color:var(--text-muted); width:16px"></i></div>' +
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

function renderAll() {
    renderPaket();
    renderLayanan();
    renderOrderan();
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
    state.orderan = Array.isArray(data.orderan) ? data.orderan : [];
    state.loaded = true;
    renderAll();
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
// Load: cache instan -> refresh background senyap
// ---------------------------------------------------------------------------
let inflight = null;

async function loadData() {
    if (inflight) return inflight;
    inflight = (async () => {
        try {
            const response = await fetch(API_URL + '/bootstrap', { headers: { 'Accept': 'application/json' } });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const json = await response.json();
            if (!json || json.status !== 'success' || !json.data) throw new Error('Respons tidak valid');

            const cached = readCache();
            const changed = !state.loaded || JSON.stringify(cached) !== JSON.stringify(json.data);
            writeCache(json.data);
            if (changed) applyData(json.data);
            hideError();
        } catch (err) {
            console.error('Gagal memuat data:', err);
            if (!state.loaded) {
                [els.paket, els.layanan, els.orderan].forEach((el) => {
                    el.innerHTML = emptyHtml('Data gagal dimuat');
                    el.removeAttribute('aria-busy');
                });
                showError('Gagal memuat data. Periksa koneksi Anda lalu coba lagi.', false);
            } else {
                showError('Tidak dapat memperbarui data. Menampilkan data terakhir yang tersimpan.', true);
            }
        } finally {
            inflight = null;
        }
    })();
    return inflight;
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

loadData();

// Refresh senyap saat tab kembali aktif
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') loadData();
});
