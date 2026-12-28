// Otomatis ganti ke '/api' di Vercel, dan 'http://localhost:3000/api' saat offline/lokal
const API_URL = window.location.origin.includes('http') && !window.location.origin.includes('localhost')
    ? '/api'
    : 'http://localhost:3000/api';

// ---------------------------------------------------------------------------
// Token Management
// ---------------------------------------------------------------------------
const getToken = () => localStorage.getItem('ayik_token');
const setToken = (token) => localStorage.setItem('ayik_token', token);
const removeToken = () => localStorage.removeItem('ayik_token');

// Auto redirect if not logged in
const checkAuth = () => {
    const token = getToken();
    const path = window.location.pathname;
    const isLoginPage = path.endsWith('login.html') || path === '/login';
    const isIndexPage = path.endsWith('index.html') || path === '/';

    if (!token && !isLoginPage && !isIndexPage) {
        window.location.href = '/login.html';
    } else if (token && isLoginPage) {
        window.location.href = '/dashboard.html';
    }
};

checkAuth();

// ---------------------------------------------------------------------------
// Keamanan: escaping HTML untuk data dinamis
// ---------------------------------------------------------------------------
const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatRupiah = (value) => 'Rp ' + (Number(value) || 0).toLocaleString('id-ID');

const refreshIcons = () => {
    if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
};

// ---------------------------------------------------------------------------
// Status orderan (kompatibel dengan data lama "Diproses" / "Selesai")
// ---------------------------------------------------------------------------
// 4 tahap status admin. Admin bebas mengubah ke status mana saja (termasuk membatalkan Sudah Diambil).
const ORDER_STATUSES = ['Diterima', 'Diproses', 'Selesai', 'Diambil'];

const STATUS_DISPLAY_LABELS = {
    Diterima: 'Diterima',
    Diproses: 'Diproses',
    Selesai: 'Selesai',
    Diambil: 'Sudah Diambil'
};

// Status lama dari alur 5 tahap ditampilkan sebagai "Diproses"
const LEGACY_IN_PROGRESS = ['Dicuci', 'Disetrika', 'Siap Diambil', 'Siap_Diambil', 'SiapDiambil'];

const normalizeStatus = (status) => {
    const s = String(status ?? '');
    return LEGACY_IN_PROGRESS.includes(s) ? 'Diproses' : s;
};

const statusLabel = (status) => {
    const norm = normalizeStatus(status);
    return STATUS_DISPLAY_LABELS[norm] || norm;
};

const statusClass = (status) => {
    switch (normalizeStatus(status)) {
        case 'Diambil': return 'status-diambil';
        case 'Selesai': return 'status-selesai';
        case 'Diterima': return 'status-diterima';
        default: return 'status-diproses';
    }
};

const isActiveStatus = (status) => {
    const norm = normalizeStatus(status);
    return norm !== 'Selesai' && norm !== 'Diambil';
};

const statusBadgeHtml = (status) => {
    const norm = normalizeStatus(status);
    return '<span class="status-badge ' + statusClass(norm) + '">' + escapeHtml(statusLabel(norm)) + '</span>';
};

const statusSwitchHtml = (id, status, busy = false) => {
    const active = normalizeStatus(status);
    const idAttr = escapeHtml(id);
    const buttons = ORDER_STATUSES.map((st) => {
        const key = st.toLowerCase();
        const isActive = active === st;
        const label = statusLabel(st);
        return '<button type="button" class="status-btn status-btn-' + key + (isActive ? ' is-active' : '') + '"' +
            ' data-action="set-status" data-id="' + idAttr + '" data-status="' + st + '"' +
            ' aria-pressed="' + (isActive ? 'true' : 'false') + '"' + (busy ? ' disabled' : '') + '>' + escapeHtml(label) + '</button>';
    }).join('');
    return '<div class="status-switch' + (busy ? ' is-busy' : '') + '" role="group" aria-label="Status orderan #' + idAttr + '" data-order-id="' + idAttr + '">' + buttons + '</div>';
};

const applyStatusSwitchVisual = (group, targetStatus) => {
    if (!group) return;
    group.querySelectorAll('button[data-action="set-status"]').forEach((b) => {
        const active = b.dataset.status === targetStatus;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
};

const setStatusSwitchBusy = (group, busy) => {
    if (!group) return;
    group.classList.toggle('is-busy', busy);
    group.querySelectorAll('button[data-action="set-status"]').forEach((b) => {
        b.disabled = busy;
    });
};


// ---------------------------------------------------------------------------
// Generic Fetch Wrapper
// ---------------------------------------------------------------------------
const fetchAPI = async (endpoint, options = {}) => {
    const token = getToken();
    const headers = {
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': 'Bearer ' + token } : {})
    };

    let response;
    try {
        response = await fetch(API_URL + endpoint, {
            ...options,
            headers: {
                ...headers,
                ...options.headers
            }
        });
    } catch (error) {
        console.error('API Error:', error);
        throw new Error('Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
    }

    let data = null;
    try {
        data = await response.json();
    } catch (e) {
        data = null;
    }

    if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
            removeToken();
            window.location.href = '/login.html';
        }
        let message = (data && data.message) || 'Terjadi kesalahan. Silakan coba lagi.';
        if (data && Array.isArray(data.errors) && data.errors.length > 0) {
            message = data.errors.map((e) => e.msg).filter(Boolean).join(', ') || message;
        }
        if (response.status === 429) {
            message = (data && data.message) || 'Terlalu banyak percobaan. Silakan coba lagi nanti.';
        }
        const err = new Error(message);
        err.status = response.status;
        throw err;
    }

    return data ?? {};
};

const logout = () => {
    removeToken();
    clearDataCache();
    window.location.href = '/login.html';
};

// ---------------------------------------------------------------------------
// localStorage instant cache (berversi)
// ---------------------------------------------------------------------------
const CACHE_VERSION = 'v1';
const CACHE_PREFIX = 'ayik_cache_' + CACHE_VERSION + '_';
const CACHE_RESOURCES = ['bootstrap', 'paket', 'layanan', 'orderan'];

const readCache = (name) => {
    try {
        const raw = localStorage.getItem(CACHE_PREFIX + name);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && Object.prototype.hasOwnProperty.call(parsed, 'data') ? parsed.data : null;
    } catch (e) {
        return null;
    }
};

const writeCache = (name, data) => {
    try {
        localStorage.setItem(CACHE_PREFIX + name, JSON.stringify({ data, savedAt: Date.now() }));
    } catch (e) {
        // storage penuh / tidak tersedia: abaikan
    }
};

/** Hapus cache data (dipanggil setelah POST/PUT/DELETE admin dan saat logout). */
const clearDataCache = (names = CACHE_RESOURCES) => {
    try {
        names.forEach((n) => localStorage.removeItem(CACHE_PREFIX + n));
        // bersihkan versi cache lama jika ada
        Object.keys(localStorage)
            .filter((k) => (k.startsWith('ayik:cache:') || k.startsWith('ayik_cache_')) && !k.startsWith(CACHE_PREFIX))
            .forEach((k) => localStorage.removeItem(k));
    } catch (e) { /* abaikan */ }
};

const sameData = (a, b) => {
    try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
};

/**
 * Muat satu resource dengan pola stale-while-revalidate di browser:
 * 1. render instan dari localStorage (jika ada)
 * 2. fetch di background, simpan cache, render ulang hanya jika data berubah
 *
 * options: { fresh: bool, onData(data, meta), onError(err, meta), onDone() }
 * meta: { fromCache: bool, changed: bool }
 */
const loadResource = async (name, endpoint, options = {}) => {
    const { fresh = false, onData = () => {}, onError = () => {}, onDone = () => {} } = options;
    const cached = readCache(name);
    const hasCache = cached !== null && cached !== undefined;
    if (hasCache) {
        try { onData(cached, { fromCache: true, changed: true }); } catch (e) { console.error(e); }
    }

    const sep = endpoint.includes('?') ? '&' : '?';
    const url = fresh ? endpoint + sep + 'fresh=1' : endpoint;
    try {
        const res = await fetchAPI(url);
        const data = res.data;
        const changed = !hasCache || !sameData(cached, data);
        writeCache(name, data);
        if (changed) onData(data, { fromCache: false, changed: true });
        return { ok: true, data, hasCache };
    } catch (err) {
        onError(err, { hasCache });
        return { ok: false, error: err, hasCache };
    } finally {
        onDone();
    }
};

// Sinkronisasi ke halaman publik di perangkat yang sama setelah mutasi admin berhasil
const SYNC_CHANNEL = 'ayik_loundrey_updates';
const DATA_VERSION_KEY = 'ayik_data_version';

const notifyPublicUpdate = (resource, detail = null) => {
    const stamp = String(Date.now());
    try {
        // storage event terkirim ke tab lain di origin yang sama
        localStorage.setItem(DATA_VERSION_KEY, stamp);
    } catch (e) { /* abaikan */ }
    if (typeof BroadcastChannel === 'function') {
        try {
            const channel = new BroadcastChannel(SYNC_CHANNEL);
            const payload = { type: 'mutation', resource: resource || null, at: stamp };
            if (detail && typeof detail === 'object') Object.assign(payload, detail);
            channel.postMessage(payload);
            channel.close();
        } catch (e) { /* abaikan */ }
    }
};

/** Setelah mutasi admin: bersihkan cache terkait & beri tahu halaman publik. Pemanggil lalu memuat ulang dengan fresh=1. */
const invalidateAfterMutation = (resource, detail = null) => {
    clearDataCache();
    notifyPublicUpdate(resource, detail);
};

// ---------------------------------------------------------------------------
// UI helpers: error banner + retry, loading tombol
// ---------------------------------------------------------------------------
// State error admin (DESIGN_SPEC §6): ikon, judul, pesan, tombol "Coba Lagi".
// container: elemen banner; options.tbody + options.cols: tampilkan state di dalam kartu tabel saat tidak ada data.
const showErrorBanner = (container, message, onRetry, options = {}) => {
    const buildRetry = () => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-retry';
        btn.innerHTML = '<i data-lucide="refresh-cw" aria-hidden="true"></i> Coba Lagi';
        btn.addEventListener('click', () => {
            btn.disabled = true;
            btn.textContent = 'Memuat...';
            onRetry();
        });
        return btn;
    };
    if (options.tbody && options.cols) {
        const td = document.createElement('td');
        td.colSpan = options.cols;
        const box = document.createElement('div');
        box.className = 'admin-state';
        box.setAttribute('role', 'alert');
        const icon = document.createElement('div');
        icon.className = 'state-icon';
        icon.innerHTML = '<i data-lucide="wifi-off" aria-hidden="true"></i>';
        const h = document.createElement('h3');
        h.textContent = options.title || 'Gagal memuat data';
        const p = document.createElement('p');
        p.textContent = message || 'Periksa koneksi internet kamu, lalu coba lagi.';
        box.appendChild(icon);
        box.appendChild(h);
        box.appendChild(p);
        if (typeof onRetry === 'function') box.appendChild(buildRetry());
        td.appendChild(box);
        const tr = document.createElement('tr');
        tr.appendChild(td);
        options.tbody.innerHTML = '';
        options.tbody.appendChild(tr);
        if (container) { container.innerHTML = ''; container.hidden = true; }
        refreshIcons();
        return;
    }
    if (!container) return;
    container.innerHTML = '';
    const banner = document.createElement('div');
    banner.className = 'error-banner';
    banner.setAttribute('role', 'alert');

    const text = document.createElement('span');
    text.className = 'error-banner-text';
    text.textContent = message || 'Gagal memuat data.';
    banner.appendChild(text);

    if (typeof onRetry === 'function') banner.appendChild(buildRetry());
    container.appendChild(banner);
    container.hidden = false;
    refreshIcons();
};

const hideErrorBanner = (container) => {
    if (!container) return;
    container.innerHTML = '';
    container.hidden = true;
};

/** Set tombol ke state loading; kembalikan fungsi untuk mengembalikan state semula. */
const setButtonLoading = (btn, loadingText) => {
    if (!btn) return () => {};
    const original = btn.innerHTML;
    const wasDisabled = btn.disabled;
    btn.disabled = true;
    btn.classList.add('is-loading');
    btn.setAttribute('aria-busy', 'true');
    btn.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span> ' + escapeHtml(loadingText || 'Memproses...');
    return () => {
        btn.disabled = wasDisabled;
        btn.classList.remove('is-loading');
        btn.removeAttribute('aria-busy');
        btn.innerHTML = original;
        refreshIcons();
    };
};

// ---------------------------------------------------------------------------
// Tema Admin: Dark Mode (default) & Light Mode + sinkronisasi antar-tab
// ---------------------------------------------------------------------------
const THEME_STORAGE_KEY = 'ayik_admin_theme';

const getAdminTheme = () => {
    try {
        return localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
    } catch (_) {
        return 'dark';
    }
};

const syncThemeToggleButtons = (theme) => {
    const isLight = theme === 'light';
    const nextLabel = isLight ? 'Ganti ke mode gelap' : 'Ganti ke mode terang';
    const textLabel = isLight ? 'Mode Gelap' : 'Mode Terang';
    const iconName = isLight ? 'moon' : 'sun';

    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
        btn.setAttribute('aria-pressed', isLight ? 'true' : 'false');
        btn.setAttribute('aria-label', nextLabel);
        btn.setAttribute('title', nextLabel);

        const oldIcon = btn.querySelector('svg, i[data-lucide]');
        const newIcon = document.createElement('i');
        newIcon.setAttribute('data-lucide', iconName);
        newIcon.setAttribute('aria-hidden', 'true');
        if (oldIcon) oldIcon.replaceWith(newIcon);
        else btn.prepend(newIcon);

        const labelEl = btn.querySelector('.theme-toggle-label');
        if (labelEl) labelEl.textContent = textLabel;
    });
    refreshIcons();
};

const applyAdminTheme = (theme, persist = false) => {
    const normalized = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', normalized);
    if (persist) {
        try { localStorage.setItem(THEME_STORAGE_KEY, normalized); } catch (_) {}
    }
    syncThemeToggleButtons(normalized);
    return normalized;
};

const toggleAdminTheme = () => {
    const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    return applyAdminTheme(current === 'light' ? 'dark' : 'light', true);
};

window.addEventListener('storage', (e) => {
    if (e.key === THEME_STORAGE_KEY) {
        applyAdminTheme(e.newValue === 'light' ? 'light' : 'dark', false);
    }
});

// Logout & theme toggle via event listener (tanpa inline handler)
document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-action="logout"]').forEach((btn) => btn.addEventListener('click', logout));
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => btn.addEventListener('click', toggleAdminTheme));
    applyAdminTheme(getAdminTheme(), false);
});
