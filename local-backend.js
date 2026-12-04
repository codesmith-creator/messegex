(function () {
  const API_BASE = (window.CHATFLOW_API_URL || '').replace(/\/+$/, '');
  const LS_USERS = 'chatflow_local_users_v1';
  const LS_MSGS = 'chatflow_local_msgs_v1';
  const LS_DELETED = 'chatflow_local_deleted_v1';
  const LS_ACTIVITIES = 'chatflow_local_activities_v1';
  const LS_SETTINGS = 'chatflow_local_settings_v1';
  const LS_SESSION = 'chatflow_local_session_v1';
  const CHANNEL_NAME = 'chatflow_realtime_v1';

  let modePromise = null;
  let bc = null;

  function getChannel() {
    if (!bc && typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(CHANNEL_NAME);
    }
    return bc;
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
      if (key === LS_MSGS && Array.isArray(val) && val.length > 10) {
        try {
          localStorage.setItem(key, JSON.stringify(val.slice(-20)));
        } catch {}
      }
    }
  }

  function logLocalActivity(username, action, details = '') {
    const list = loadJson(LS_ACTIVITIES, []);
    list.unshift({
      id: 'act_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      username,
      action,
      details: String(details || '').slice(0, 200),
      timestamp: new Date().toISOString()
    });
    saveJson(LS_ACTIVITIES, list.slice(0, 300));
  }

  function ensureLocalSeed() {
    const users = loadJson(LS_USERS, {});
    let changed = false;
    if (!users.admin) {
      users.admin = {
        username: 'admin',
        password: 'Admin@Secret2024!',
        isAdmin: true,
        displayName: 'Admin',
        status: 'offline',
        createdAt: new Date().toISOString(),
        lastSeen: new Date().toISOString(),
        banned: false
      };
      changed = true;
    }
    if (!users.user1) {
      users.user1 = {
        username: 'user1',
        password: 'User@123456',
        isAdmin: false,
        displayName: 'User One',
        status: 'offline',
        createdAt: new Date().toISOString(),
        lastSeen: new Date().toISOString(),
        banned: false
      };
      changed = true;
    }
    if (changed) saveJson(LS_USERS, users);
    if (!localStorage.getItem(LS_SETTINGS)) {
      saveJson(LS_SETTINGS, {
        appName: 'WhatsApp',
        maxMessageLength: 2000,
        allowRegistration: true,
        maintenanceMode: false
      });
    }
    if (!localStorage.getItem(LS_MSGS)) saveJson(LS_MSGS, []);
    if (!localStorage.getItem(LS_DELETED)) saveJson(LS_DELETED, []);
    if (!localStorage.getItem(LS_ACTIVITIES)) saveJson(LS_ACTIVITIES, []);
  }

  async function detectMode() {
    if (modePromise) return modePromise;
    modePromise = (async () => {
      if (window.location.protocol === 'file:') {
        ensureLocalSeed();
        return 'local';
      }
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 2000) : null;
        const res = await fetch(API_BASE + '/api/health', {
          credentials: API_BASE ? 'include' : 'same-origin',
          signal: controller ? controller.signal : undefined
        });
        if (timer) clearTimeout(timer);
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = await res.json();
          if (data && data.ok) return 'server';
        }
      } catch {}
      ensureLocalSeed();
      return 'local';
    })();
    return modePromise;
  }

  async function serverFetch(path, options = {}) {
    const token = localStorage.getItem('token');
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

  function getLocalSessionUser() {
    ensureLocalSeed();
    const uname = localStorage.getItem(LS_SESSION);
    if (!uname) return null;
    const users = loadJson(LS_USERS, {});
    const u = users[uname];
    if (!u || u.banned) return null;
    return u;
  }

  function emitLocal(type, payload) {
    const ch = getChannel();
    if (ch) ch.postMessage({ type, payload });
  }

  function createLocalSocket(me) {
    const handlers = {};
    const ch = getChannel();

    function trigger(ev, data) {
      (handlers[ev] || []).forEach(fn => {
        try { fn(data); } catch {}
      });
    }

    window.addEventListener('storage', (e) => {
      if (e.key === LS_MSGS && e.newValue) {
        try {
          const arr = JSON.parse(e.newValue);
          const latest = arr[arr.length - 1];
          if (latest && (latest.to === 'all' || latest.to === me.username || latest.from === me.username)) {
            trigger('new_message', latest);
          }
        } catch {}
      } else if (e.key === LS_USERS) {
        trigger('user_list_updated', {});
      }
    });

    if (ch) {
      ch.onmessage = (e) => {
        const { type, payload } = e.data || {};
        if (!type) return;
        if (type === 'new_message') {
          if (payload.to === 'all' || payload.to === me.username || payload.from === me.username) {
            trigger('new_message', payload);
          }
        } else if (type === 'user_typing') {
          if (payload.from !== me.username && (payload.to === 'all' || payload.to === me.username)) {
            trigger('user_typing', payload);
          }
        } else if (type === 'user_stop_typing') {
          if (payload.from !== me.username) trigger('user_stop_typing', payload);
        } else if (type === 'force_disconnect') {
          if (payload.username === me.username) trigger('force_disconnect', { reason: payload.reason });
        } else if (['call_offer', 'call_answer', 'call_ice', 'call_reject', 'call_end'].includes(type)) {
          if (payload.to === me.username) trigger(type, payload);
        } else {
          trigger(type, payload);
        }
      };
    }

    const sock = {
      connected: true,
      on(ev, fn) {
        handlers[ev] = handlers[ev] || [];
        handlers[ev].push(fn);
        if (ev === 'connect') setTimeout(() => fn(), 0);
      },
      emit(ev, data) {
        const users = loadJson(LS_USERS, {});
        const currentUser = users[me.username];
        if (!currentUser || currentUser.banned) {
          trigger('force_disconnect', { reason: 'Banned or invalid' });
          return;
        }
        const settings = loadJson(LS_SETTINGS, { maxMessageLength: 2000, maintenanceMode: false });
        if (ev === 'send_message') {
          if (settings.maintenanceMode && !currentUser.isAdmin) {
            trigger('error_msg', { error: 'Maintenance mode active' });
            return;
          }
          let msg;
          if (data?.type === 'voice') {
            if (!data.audio) return;
            msg = {
              id: 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
              type: 'voice',
              from: me.username,
              fromDisplay: currentUser.displayName,
              to: data?.to || 'all',
              audio: data.audio,
              duration: Number(data.duration) || 0,
              content: '🎤 Voice message',
              timestamp: new Date().toISOString()
            };
            logLocalActivity(me.username, 'voice_message', `To ${msg.to} (${msg.duration}s)`);
          } else {
            const content = (data?.content || '').trim();
            if (!content || content.length > (settings.maxMessageLength || 2000)) return;
            msg = {
              id: 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
              type: 'text',
              from: me.username,
              fromDisplay: currentUser.displayName,
              to: data?.to || 'all',
              content,
              timestamp: new Date().toISOString()
            };
            logLocalActivity(me.username, 'send_message', `To ${msg.to}: "${content.slice(0, 60)}"`);
          }
          const msgs = loadJson(LS_MSGS, []);
          msgs.push(msg);
          saveJson(LS_MSGS, msgs.slice(-600));
          trigger('new_message', msg);
          emitLocal('new_message', msg);
        } else if (ev === 'typing') {
          emitLocal('user_typing', { from: me.username, displayName: currentUser.displayName, to: data?.to || 'all' });
        } else if (ev === 'stop_typing') {
          emitLocal('user_stop_typing', { from: me.username, to: data?.to || 'all' });
        } else if (['call_offer', 'call_answer', 'call_ice', 'call_reject', 'call_end'].includes(ev)) {
          if (ev === 'call_offer') logLocalActivity(me.username, 'call_offer', `${data?.callType || 'audio'} call to @${data?.to}`);
          emitLocal(ev, Object.assign({}, data, { from: me.username, fromDisplay: currentUser.displayName }));
        }
      },
      disconnect() {
        sock.connected = false;
        const users = loadJson(LS_USERS, {});
        if (users[me.username]) {
          users[me.username].status = 'offline';
          users[me.username].lastSeen = new Date().toISOString();
          saveJson(LS_USERS, users);
          emitLocal('user_status', { username: me.username, status: 'offline', displayName: users[me.username].displayName });
        }
      }
    };

    const users = loadJson(LS_USERS, {});
    if (users[me.username]) {
      users[me.username].status = 'online';
      users[me.username].lastSeen = new Date().toISOString();
      saveJson(LS_USERS, users);
      emitLocal('user_status', { username: me.username, status: 'online', displayName: users[me.username].displayName });
    }

    return sock;
  }

  function loadSocketIoScript() {
    if (window.io) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = API_BASE + '/socket.io/socket.io.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Failed to load Socket.IO client'));
      document.head.appendChild(s);
    });
  }

  window.ChatFlowClient = {
    detectMode,

    async login(username, password) {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) throw new Error(data?.error || `Server error (${res.status})`);
        if (data?.token) localStorage.setItem('token', data.token);
        return data;
      }

      ensureLocalSeed();
      const key = (username || '').toLowerCase().trim();
      const users = loadJson(LS_USERS, {});
      const u = users[key];
      if (!u || u.password !== password) throw new Error('Invalid username or password');
      if (u.banned) throw new Error('Account banned');
      u.status = 'online';
      u.lastSeen = new Date().toISOString();
      saveJson(LS_USERS, users);
      localStorage.setItem(LS_SESSION, key);
      logLocalActivity(key, 'login', 'Signed in');
      return { success: true, user: { username: u.username, displayName: u.displayName, isAdmin: u.isAdmin } };
    },

    async register(username, password, displayName) {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password, displayName })
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) throw new Error(data?.error || `Server error (${res.status})`);
        return data;
      }

      ensureLocalSeed();
      const settings = loadJson(LS_SETTINGS, { allowRegistration: true });
      if (settings.allowRegistration === false) throw new Error('Registration disabled');
      const key = (username || '').toLowerCase().trim();
      if (!key || !password) throw new Error('Username & password required');
      if (key.length < 3 || key.length > 32) throw new Error('Username must be 3-32 characters');
      if (!/^[a-z0-9_.-]+$/.test(key)) throw new Error('Username may only contain letters, numbers, _, ., -');
      if (password.length < 6) throw new Error('Password min 6 chars');
      const users = loadJson(LS_USERS, {});
      if (users[key] || key === 'admin') throw new Error('Username already taken');

      const cleanDisplay = (displayName || key).trim().slice(0, 50);
      users[key] = {
        username: key,
        password,
        isAdmin: false,
        displayName: cleanDisplay,
        status: 'offline',
        createdAt: new Date().toISOString(),
        lastSeen: new Date().toISOString(),
        banned: false
      };
      saveJson(LS_USERS, users);
      logLocalActivity(key, 'register', `Registered as ${cleanDisplay}`);
      emitLocal('user_list_updated', {});
      return { success: true };
    },

    async logout() {
      const mode = await detectMode();
      if (mode === 'server') {
        try { await serverFetch('/api/logout', { method: 'POST' }); } catch {}
        localStorage.removeItem('token');
        return;
      }
      const uname = localStorage.getItem(LS_SESSION);
      const users = loadJson(LS_USERS, {});
      if (uname && users[uname]) {
        users[uname].status = 'offline';
        users[uname].lastSeen = new Date().toISOString();
        saveJson(LS_USERS, users);
        logLocalActivity(uname, 'logout', 'Signed out');
        emitLocal('user_status', { username: uname, status: 'offline', displayName: users[uname].displayName });
      }
      localStorage.removeItem(LS_SESSION);
    },

    async me() {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/me');
        if (!res.ok) {
          localStorage.removeItem('token');
          return null;
        }
        return await res.json();
      }
      const u = getLocalSessionUser();
      if (!u) return null;
      return { username: u.username, displayName: u.displayName, isAdmin: u.isAdmin, status: u.status };
    },

    async updateProfile(displayName) {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/me/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName })
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) throw new Error(data?.error || 'Failed to update settings');
        return data.user;
      }
      const me = getLocalSessionUser();
      if (!me) throw new Error('Unauthorized');
      const users = loadJson(LS_USERS, {});
      if (typeof displayName === 'string' && displayName.trim()) {
        users[me.username].displayName = displayName.trim().slice(0, 50);
        saveJson(LS_USERS, users);
        logLocalActivity(me.username, 'update_profile', `Updated display name to ${users[me.username].displayName}`);
        emitLocal('user_list_updated', {});
      }
      return { username: me.username, displayName: users[me.username].displayName, isAdmin: me.isAdmin };
    },

    async getUsers() {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/users');
        return res.ok ? await res.json() : [];
      }
      const me = getLocalSessionUser();
      if (!me) return [];
      const users = loadJson(LS_USERS, {});
      return Object.values(users)
        .filter(u => !u.banned && u.username !== me.username)
        .map(u => ({
          username: u.username,
          displayName: u.displayName,
          status: u.status,
          isAdmin: u.isAdmin,
          lastSeen: u.lastSeen
        }));
    },

    async getMessages() {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/messages');
        return res.ok ? await res.json() : [];
      }
      const me = getLocalSessionUser();
      if (!me) return [];
      const msgs = loadJson(LS_MSGS, []);
      return msgs.filter(m => m.to === 'all' || m.to === me.username || m.from === me.username).slice(-200);
    },

    async deleteMessage(id) {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/messages/' + encodeURIComponent(id), { method: 'DELETE' });
        const data = await parseJsonSafe(res);
        if (!res.ok) throw new Error(data?.error || 'Failed to delete message');
        return;
      }
      const me = getLocalSessionUser();
      if (!me) throw new Error('Unauthorized');
      const msgs = loadJson(LS_MSGS, []);
      const idx = msgs.findIndex(m => m.id === id);
      if (idx === -1) throw new Error('Message not found');
      const msg = msgs[idx];
      if (msg.from !== me.username && !me.isAdmin) throw new Error('Cannot delete another user\'s message');
      msgs.splice(idx, 1);
      saveJson(LS_MSGS, msgs);

      const deleted = loadJson(LS_DELETED, []);
      deleted.unshift({
        id: msg.id,
        originalFrom: msg.from,
        originalFromDisplay: msg.fromDisplay,
        to: msg.to,
        content: msg.content,
        type: msg.type || 'text',
        deletedBy: me.username,
        deletedByDisplay: me.displayName,
        deletedAt: new Date().toISOString()
      });
      saveJson(LS_DELETED, deleted.slice(0, 300));
      logLocalActivity(me.username, 'delete_message', `Deleted message from @${msg.from}: "${String(msg.content || '').slice(0, 60)}"`);
      emitLocal('message_deleted', { id: msg.id, deletedBy: me.username });
    },

    async connectSocket(me) {
      const mode = await detectMode();
      if (mode === 'server') {
        await loadSocketIoScript();
        const token = localStorage.getItem('token');
        return window.io(API_BASE || undefined, {
          auth: token ? { token } : {},
          withCredentials: true,
          reconnection: true,
          reconnectionAttempts: Infinity,
          reconnectionDelay: 1000,
          reconnectionDelayMax: 5000
        });
      }
      return createLocalSocket(me);
    },

    async adminGetSettings() {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/admin/settings');
        if (!res.ok) throw new Error('Failed to load settings');
        return await res.json();
      }
      return loadJson(LS_SETTINGS, { appName: 'WhatsApp', maxMessageLength: 2000, allowRegistration: true, maintenanceMode: false });
    },

    async adminSaveSettings(payload) {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/admin/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error('Failed to save');
        return await res.json();
      }
      const me = getLocalSessionUser();
      const s = loadJson(LS_SETTINGS, {});
      Object.assign(s, payload);
      saveJson(LS_SETTINGS, s);
      if (me) logLocalActivity(me.username, 'update_settings', `App: ${s.appName}`);
      emitLocal('settings_updated', s);
      return { success: true };
    },

    async adminGetUsers() {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/admin/users');
        return res.ok ? await res.json() : [];
      }
      ensureLocalSeed();
      return Object.values(loadJson(LS_USERS, {}));
    },

    async adminGetMessages() {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/admin/messages');
        return res.ok ? await res.json() : [];
      }
      return loadJson(LS_MSGS, []).slice(-300);
    },

    async adminRewriteMessage(id, content) {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/admin/messages/' + encodeURIComponent(id), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content })
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) throw new Error(data?.error || 'Failed to rewrite message');
        return data.message;
      }
      const me = getLocalSessionUser();
      const msgs = loadJson(LS_MSGS, []);
      const msg = msgs.find(m => m.id === id);
      if (!msg) throw new Error('Message not found');
      const oldContent = msg.content;
      msg.content = content.trim();
      msg.editedByAdmin = true;
      msg.editedAt = new Date().toISOString();
      saveJson(LS_MSGS, msgs);
      if (me) logLocalActivity(me.username, 'rewrite_message', `Rewrote @${msg.from}'s message: "${String(oldContent).slice(0, 40)}" -> "${msg.content.slice(0, 40)}"`);
      emitLocal('message_updated', msg);
      return msg;
    },

    async adminGetActivities() {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/admin/activities');
        return res.ok ? await res.json() : [];
      }
      return loadJson(LS_ACTIVITIES, []).slice(0, 200);
    },

    async adminGetDeletedMessages() {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/admin/deleted-messages');
        return res.ok ? await res.json() : [];
      }
      return loadJson(LS_DELETED, []).slice(0, 200);
    },

    async adminBanUser(username, ban) {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/admin/ban', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, ban })
        });
        if (!res.ok) throw new Error('Action failed');
        return;
      }
      const me = getLocalSessionUser();
      const users = loadJson(LS_USERS, {});
      if (users[username]) {
        users[username].banned = !!ban;
        if (ban) users[username].status = 'offline';
        saveJson(LS_USERS, users);
        if (me) logLocalActivity(me.username, ban ? 'ban_user' : 'unban_user', `@${username}`);
        if (ban) emitLocal('force_disconnect', { username, reason: 'You were banned by admin' });
        emitLocal('user_list_updated', {});
      }
    },

    async adminDeleteUser(username) {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/admin/user/' + encodeURIComponent(username), { method: 'DELETE' });
        if (!res.ok) throw new Error('Delete failed');
        return;
      }
      const me = getLocalSessionUser();
      const users = loadJson(LS_USERS, {});
      delete users[username];
      saveJson(LS_USERS, users);
      const msgs = loadJson(LS_MSGS, []).filter(m => m.from !== username && m.to !== username);
      saveJson(LS_MSGS, msgs);
      if (me) logLocalActivity(me.username, 'delete_user', `Deleted @${username}`);
      emitLocal('force_disconnect', { username, reason: 'Your account was deleted by admin' });
      emitLocal('user_list_updated', {});
    },

    async adminClearMessages() {
      const mode = await detectMode();
      if (mode === 'server') {
        const res = await serverFetch('/api/admin/messages', { method: 'DELETE' });
        if (!res.ok) throw new Error('Failed to clear messages');
        return;
      }
      const me = getLocalSessionUser();
      const msgs = loadJson(LS_MSGS, []);
      const deleted = loadJson(LS_DELETED, []);
      msgs.forEach(msg => {
        deleted.unshift({
          id: msg.id,
          originalFrom: msg.from,
          originalFromDisplay: msg.fromDisplay,
          to: msg.to,
          content: msg.content,
          type: msg.type || 'text',
          deletedBy: me ? me.username : 'admin',
          deletedByDisplay: me ? me.displayName : 'Admin',
          deletedAt: new Date().toISOString()
        });
      });
      saveJson(LS_DELETED, deleted.slice(0, 300));
      saveJson(LS_MSGS, []);
      if (me) logLocalActivity(me.username, 'clear_messages', `Cleared ${msgs.length} messages`);
      emitLocal('messages_cleared', {});
    }
  };
})();
