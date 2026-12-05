(function () {
  const API_BASE = (window.CHATFLOW_API_URL || '').replace(/\/+$/, '');

  async function serverFetch(path, options = {}) {
    const token = sessionStorage.getItem('token');
    const headers = Object.assign({}, options.headers || {});
    if (token && !headers.Authorization) {
      headers.Authorization = 'Bearer ' + token;
    }
    return fetch(API_BASE + path, Object.assign({
      credentials: API_BASE ? 'include' : 'same-origin'
    }, options, { headers }));
  }

  async function parseJsonSafe(res) {
    try { return await res.json(); } catch { return null; }
  }

  function loadSocketIoScript() {
    if (window.io) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = API_BASE + '/socket.io/socket.io.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Failed to load Socket.IO client from server'));
      document.head.appendChild(s);
    });
  }

  window.ChatFlowClient = {
    async checkHealth() {
      if (window.location.protocol === 'file:') return false;
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
        const res = await fetch(API_BASE + '/api/health', {
          credentials: API_BASE ? 'include' : 'same-origin',
          signal: controller ? controller.signal : undefined
        });
        if (timer) clearTimeout(timer);
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = await res.json();
          return !!(data && data.ok);
        }
      } catch {}
      return false;
    },

    async login(username, password) {
      const res = await serverFetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || `Online server error (${res.status}). Check config.js.`);
      if (data?.token) sessionStorage.setItem('token', data.token);
      return data;
    },

    async register(username, password, displayName) {
      const res = await serverFetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, displayName })
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || `Online server error (${res.status}). Check config.js.`);
      return data;
    },

    async logout() {
      try { await serverFetch('/api/logout', { method: 'POST' }); } catch {}
      sessionStorage.removeItem('token');
    },

    async me() {
      try {
        const res = await serverFetch('/api/me');
        if (!res.ok) {
          sessionStorage.removeItem('token');
          return null;
        }
        return await res.json();
      } catch {
        return null;
      }
    },

    async updateProfile(displayName) {
      const res = await serverFetch('/api/me/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName })
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || 'Failed to update settings');
      return data.user;
    },

    async getUsers() {
      const res = await serverFetch('/api/users');
      return res.ok ? await res.json() : [];
    },

    async getMessages() {
      const res = await serverFetch('/api/messages');
      return res.ok ? await res.json() : [];
    },

    async deleteMessage(id) {
      const res = await serverFetch('/api/messages/' + encodeURIComponent(id), { method: 'DELETE' });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || 'Failed to delete message');
    },

    async connectSocket() {
      await loadSocketIoScript();
      const token = sessionStorage.getItem('token');
      return window.io(API_BASE || undefined, {
        auth: token ? { token } : {},
        withCredentials: true,
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000
      });
    },

    async adminGetSettings() {
      const res = await serverFetch('/api/admin/settings');
      if (!res.ok) throw new Error('Failed to load settings');
      return await res.json();
    },

    async adminSaveSettings(payload) {
      const res = await serverFetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('Failed to save');
      return await res.json();
    },

    async adminGetUsers() {
      const res = await serverFetch('/api/admin/users');
      return res.ok ? await res.json() : [];
    },

    async adminGetMessages() {
      const res = await serverFetch('/api/admin/messages');
      return res.ok ? await res.json() : [];
    },

    async adminRewriteMessage(id, content) {
      const res = await serverFetch('/api/admin/messages/' + encodeURIComponent(id), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content })
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || 'Failed to rewrite message');
      return data.message;
    },

    async adminGetActivities() {
      const res = await serverFetch('/api/admin/activities');
      return res.ok ? await res.json() : [];
    },

    async adminGetDeletedMessages() {
      const res = await serverFetch('/api/admin/deleted-messages');
      return res.ok ? await res.json() : [];
    },

    async adminBanUser(username, ban) {
      const res = await serverFetch('/api/admin/ban', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, ban })
      });
      if (!res.ok) throw new Error('Action failed');
    },

    async adminDeleteUser(username) {
      const res = await serverFetch('/api/admin/user/' + encodeURIComponent(username), { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
    },

    async adminClearMessages() {
      const res = await serverFetch('/api/admin/messages', { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to clear messages');
    }
  };
})();
