(() => {
  'use strict';

  const state = {
    csrfToken: '',
    currentPlayer: null,
    pendingReset: null,
  };

  const els = {
    bootScreen: document.getElementById('boot-screen'),
    loginView: document.getElementById('login-view'),
    dashboardView: document.getElementById('dashboard-view'),
    toastContainer: document.getElementById('toast-container'),

    loginForm: document.getElementById('login-form'),
    loginPassword: document.getElementById('admin-password'),
    loginSubmit: document.getElementById('login-submit'),
    loginError: document.getElementById('login-error'),
    loginConfigWarning: document.getElementById('login-config-warning'),

    logoutBtn: document.getElementById('logout-btn'),
    pteroWarning: document.getElementById('ptero-warning'),

    searchForm: document.getElementById('search-form'),
    searchInput: document.getElementById('player-username'),
    searchBtn: document.getElementById('search-btn'),
    searchError: document.getElementById('search-error'),

    playerSection: document.getElementById('player-section'),
    playerName: document.getElementById('player-name'),
    playerStatusBadge: document.getElementById('player-status-badge'),

    tabView: document.getElementById('tab-view'),
    tabReset: document.getElementById('tab-reset'),
    panelView: document.getElementById('panel-view'),
    panelReset: document.getElementById('panel-reset'),

    infoUsername: document.getElementById('info-username'),
    infoStatus: document.getElementById('info-status'),
    infoRegDate: document.getElementById('info-regdate'),
    infoEmail: document.getElementById('info-email'),
    extraInfoWrap: document.getElementById('extra-info-wrap'),
    extraInfoGrid: document.getElementById('extra-info-grid'),

    hashUnsupportedAlert: document.getElementById('hash-unsupported-alert'),
    resetAlgoLabel: document.getElementById('reset-algo-label'),
    resetBackendLabel: document.getElementById('reset-backend-label'),
    resetForm: document.getElementById('reset-form'),
    newPassword: document.getElementById('new-password'),
    confirmPassword: document.getElementById('confirm-password'),
    resetError: document.getElementById('reset-error'),
    cancelResetBtn: document.getElementById('cancel-reset-btn'),
    openConfirmBtn: document.getElementById('open-confirm-btn'),

    confirmModal: document.getElementById('confirm-modal'),
    confirmTargetUsername: document.getElementById('confirm-target-username'),
    modalCancelBtn: document.getElementById('modal-cancel-btn'),
    modalConfirmBtn: document.getElementById('modal-confirm-btn'),
  };

  function readCookie(name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : '';
  }

  function getCsrfToken() {
    return readCookie('imperial_csrf') || state.csrfToken || '';
  }

  function show(el) {
    el?.classList.remove('hidden');
  }

  function hide(el) {
    el?.classList.add('hidden');
  }

  function setAlert(el, message) {
    if (!message) {
      el.textContent = '';
      hide(el);
      return;
    }
    el.textContent = message;
    show(el);
  }

  function setButtonLoading(btn, loading) {
    btn.disabled = loading;
    const spinner = btn.querySelector('.spinner');
    if (spinner) {
      spinner.classList.toggle('hidden', !loading);
    }
  }

  function toast(message, type = 'success') {
    const item = document.createElement('div');
    item.className = `toast ${type}`;
    item.textContent = message;
    els.toastContainer.appendChild(item);
    window.setTimeout(() => {
      item.remove();
    }, 4200);
  }

  function formatDate(iso) {
    if (!iso) return 'Tidak tersedia';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Tidak tersedia';
    return new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'long',
      timeStyle: 'short',
    }).format(d);
  }

  function showLoginView() {
    hide(els.bootScreen);
    hide(els.dashboardView);
    hide(els.playerSection);
    hide(els.confirmModal);
    state.currentPlayer = null;
    state.pendingReset = null;
    show(els.loginView);
  }

  function showDashboardView() {
    hide(els.bootScreen);
    hide(els.loginView);
    show(els.dashboardView);
  }

  function switchTab(mode) {
    const isView = mode === 'view';
    els.tabView.classList.toggle('active', isView);
    els.tabView.setAttribute('aria-selected', String(isView));
    els.tabReset.classList.toggle('active', !isView);
    els.tabReset.setAttribute('aria-selected', String(!isView));
    els.panelView.classList.toggle('hidden', !isView);
    els.panelReset.classList.toggle('hidden', isView);
    if (isView) {
      setAlert(els.resetError, '');
      els.resetForm.reset();
    }
  }

  function createInfoItem(label, value, isMono = false) {
    const wrapper = document.createElement('div');
    wrapper.className = 'info-item';
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    if (isMono) dd.className = 'mono';
    dd.textContent = value;
    wrapper.appendChild(dt);
    wrapper.appendChild(dd);
    return wrapper;
  }

  function renderPlayer(player) {
    state.currentPlayer = player;
    els.playerName.textContent = player.username;
    els.infoUsername.textContent = player.username;
    els.infoStatus.textContent = player.registered ? 'Terdaftar' : 'Tidak terdaftar';
    els.infoRegDate.textContent = formatDate(player.regDate);
    els.infoEmail.textContent = player.email || 'Tidak tersedia';

    els.extraInfoGrid.innerHTML = '';
    const extraEntries = [];
    if (player.extra?.lastLogin) {
      extraEntries.push(['Login Terakhir', formatDate(player.extra.lastLogin), false]);
    }
    if (player.extra?.lastIp) {
      extraEntries.push(['IP Terakhir', player.extra.lastIp, true]);
    }
    if (player.extra?.regIp) {
      extraEntries.push(['IP Registrasi', player.extra.regIp, true]);
    }
    if (player.extra?.uuid) {
      extraEntries.push(['UUID', player.extra.uuid, true]);
    }
    if (player.extra?.world) {
      extraEntries.push(['World', player.extra.world, true]);
    }
    if (player.meta?.storageBackend) {
      extraEntries.push(['Database AuthMe', player.meta.storageBackend, true]);
    }

    if (extraEntries.length > 0) {
      for (const [label, value, isMono] of extraEntries) {
        els.extraInfoGrid.appendChild(createInfoItem(label, value, isMono));
      }
      show(els.extraInfoWrap);
    } else {
      hide(els.extraInfoWrap);
    }

    const algo = player.meta?.hashAlgorithm || 'UNKNOWN';
    const backend = player.meta?.storageBackend || 'UNKNOWN';
    els.resetAlgoLabel.textContent = algo;
    els.resetBackendLabel.textContent = backend;

    if (player.meta?.hashSupported === false) {
      setAlert(
        els.hashUnsupportedAlert,
        `Metode hashing AuthMe "${algo}" belum didukung atau tidak diketahui. Reset password dinonaktifkan agar database tidak rusak.`,
      );
      els.openConfirmBtn.disabled = true;
      els.newPassword.disabled = true;
      els.confirmPassword.disabled = true;
    } else {
      setAlert(els.hashUnsupportedAlert, '');
      els.openConfirmBtn.disabled = false;
      els.newPassword.disabled = false;
      els.confirmPassword.disabled = false;
    }

    switchTab('view');
    show(els.playerSection);
  }

  async function apiRequest(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    return { ok: res.ok, status: res.status, data };
  }

  async function checkSession() {
    try {
      const { ok, status, data } = await apiRequest('/api/auth/session', { method: 'GET' });
      if (status === 503 || data.configured === false) {
        showLoginView();
        const missing = Array.isArray(data.missingEnv) && data.missingEnv.length > 0
          ? ` (${data.missingEnv.join(', ')})`
          : '';
        setAlert(
          els.loginConfigWarning,
          `Akses dinonaktifkan sementara karena konfigurasi keamanan belum lengkap di Vercel${missing}.`,
        );
        els.loginSubmit.disabled = true;
        els.loginPassword.disabled = true;
        return;
      }

      if (ok && data.authenticated) {
        state.csrfToken = data.csrfToken || '';
        showDashboardView();
        if (data.pterodactylConfigured === false) {
          const missing = Array.isArray(data.missingPterodactylEnv)
            ? data.missingPterodactylEnv.join(', ')
            : 'PTERODACTYL_URL, PTERODACTYL_API_KEY, PTERODACTYL_SERVER_ID';
          setAlert(
            els.pteroWarning,
            `Konfigurasi Pterodactyl belum lengkap di Vercel: ${missing}. Pencarian akun tidak akan berjalan sebelum variabel tersebut diatur.`,
          );
        } else {
          setAlert(els.pteroWarning, '');
        }
        return;
      }

      showLoginView();
    } catch {
      showLoginView();
      setAlert(els.loginError, 'Tidak dapat memeriksa status server. Muat ulang halaman.');
    }
  }

  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    setAlert(els.loginError, '');

    const password = els.loginPassword.value;
    if (!password) {
      setAlert(els.loginError, 'Password admin wajib diisi.');
      return;
    }

    setButtonLoading(els.loginSubmit, true);
    try {
      const { ok, data } = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });

      els.loginPassword.value = '';

      if (!ok) {
        setAlert(els.loginError, data.error || 'Login gagal.');
        return;
      }

      state.csrfToken = data.csrfToken || '';
      await checkSession();
      toast('Berhasil masuk sebagai admin.', 'success');
    } catch {
      setAlert(els.loginError, 'Terjadi kesalahan jaringan saat login.');
    } finally {
      setButtonLoading(els.loginSubmit, false);
    }
  });

  els.logoutBtn.addEventListener('click', async () => {
    els.logoutBtn.disabled = true;
    try {
      await apiRequest('/api/auth/logout', {
        method: 'POST',
        headers: {
          'X-CSRF-Token': getCsrfToken(),
        },
        body: JSON.stringify({}),
      });
    } catch {
      // Tetap kembali ke halaman login.
    } finally {
      state.csrfToken = '';
      els.logoutBtn.disabled = false;
      els.searchInput.value = '';
      setAlert(els.searchError, '');
      showLoginView();
    }
  });

  els.searchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    setAlert(els.searchError, '');
    hide(els.playerSection);

    const username = els.searchInput.value.trim();
    if (!/^[a-zA-Z0-9_]{3,16}$/.test(username)) {
      setAlert(els.searchError, 'Username Minecraft harus 3–16 karakter (huruf, angka, atau underscore).');
      return;
    }

    setButtonLoading(els.searchBtn, true);
    try {
      const { ok, status, data } = await apiRequest(
        `/api/players/search?username=${encodeURIComponent(username)}`,
        { method: 'GET' },
      );

      if (status === 401) {
        showLoginView();
        setAlert(els.loginError, data.error || 'Sesi berakhir. Silakan login kembali.');
        return;
      }

      if (!ok || !data.found) {
        setAlert(els.searchError, data.error || 'Akun tidak ditemukan di database AuthMe.');
        return;
      }

      renderPlayer(data.player);
    } catch {
      setAlert(els.searchError, 'Gagal menghubungi server saat mencari akun.');
    } finally {
      setButtonLoading(els.searchBtn, false);
    }
  });

  els.tabView.addEventListener('click', () => switchTab('view'));
  els.tabReset.addEventListener('click', () => switchTab('reset'));
  els.cancelResetBtn.addEventListener('click', () => switchTab('view'));

  els.resetForm.addEventListener('submit', (e) => {
    e.preventDefault();
    setAlert(els.resetError, '');

    if (!state.currentPlayer) return;

    const newPassword = els.newPassword.value;
    const confirmPassword = els.confirmPassword.value;

    if (newPassword.length < 6 || newPassword.length > 64) {
      setAlert(els.resetError, 'Password baru harus antara 6 hingga 64 karakter.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setAlert(els.resetError, 'Konfirmasi password tidak cocok dengan password baru.');
      return;
    }

    state.pendingReset = {
      username: state.currentPlayer.username,
      newPassword,
      confirmPassword,
    };

    els.confirmTargetUsername.textContent = state.currentPlayer.username;
    show(els.confirmModal);
  });

  function closeConfirmModal() {
    hide(els.confirmModal);
    state.pendingReset = null;
  }

  els.modalCancelBtn.addEventListener('click', closeConfirmModal);
  els.confirmModal.addEventListener('click', (e) => {
    if (e.target === els.confirmModal) closeConfirmModal();
  });

  els.modalConfirmBtn.addEventListener('click', async () => {
    if (!state.pendingReset) return;
    const payload = { ...state.pendingReset, confirmed: true };
    setButtonLoading(els.modalConfirmBtn, true);

    try {
      const { ok, status, data } = await apiRequest('/api/players/reset-password', {
        method: 'POST',
        headers: {
          'X-CSRF-Token': getCsrfToken(),
        },
        body: JSON.stringify(payload),
      });

      closeConfirmModal();

      if (status === 401) {
        showLoginView();
        setAlert(els.loginError, data.error || 'Sesi berakhir. Silakan login kembali.');
        return;
      }

      if (!ok) {
        setAlert(els.resetError, data.error || 'Gagal memperbarui password.');
        toast(data.error || 'Reset password gagal.', 'error');
        return;
      }

      els.resetForm.reset();
      switchTab('view');
      toast(data.message || 'Password akun telah berhasil diperbarui.', 'success');
    } catch {
      closeConfirmModal();
      setAlert(els.resetError, 'Terjadi kesalahan jaringan saat memperbarui password.');
      toast('Reset password gagal karena gangguan koneksi.', 'error');
    } finally {
      setButtonLoading(els.modalConfirmBtn, false);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.confirmModal.classList.contains('hidden')) {
      closeConfirmModal();
    }
  });

  checkSession();
})();
