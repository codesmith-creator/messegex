const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 5e6,
  cors: {
    origin: true,
    credentials: true
  }
});

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'messegex-secret-key-2026-change-me';
// Secret Admin credentials loaded strictly from server environment variables
const ADMIN_USER = (process.env.ADMIN_USER || '').toLowerCase().trim();
const ADMIN_PASS = process.env.ADMIN_PASS || '';

// Real-time server persistence in a single file (no data/ folder)
const DB_FILE = path.join(__dirname, 'chatflow-db.json');

function loadDb() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      return {
        users: parsed.users || {},
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        deletedMessages: Array.isArray(parsed.deletedMessages) ? parsed.deletedMessages : [],
        activities: Array.isArray(parsed.activities) ? parsed.activities : [],
        settings: Object.assign({
          appName: 'messegex',
          maxMessageLength: 2000,
          allowRegistration: true,
          maintenanceMode: false
        }, parsed.settings || {})
      };
    }
  } catch (err) {
    console.error('Failed to load database:', err.message);
  }
  return {
    users: {},
    messages: [],
    deletedMessages: [],
    activities: [],
    settings: {
      appName: 'messegex',
      maxMessageLength: 2000,
      allowRegistration: true,
      maintenanceMode: false
    }
  };
}

const db = loadDb();
let { users, messages, deletedMessages, activities, settings } = db;

function saveDb() {
  const tmp = DB_FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify({ users, messages, deletedMessages, activities, settings }, null, 2));
    fs.renameSync(tmp, DB_FILE);
  } catch (err) {
    console.error('Failed to save database:', err.message);
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
  }
}

function logActivity(username, action, details = '') {
  activities.unshift({
    id: uuidv4(),
    username,
    action,
    details: String(details || '').slice(0, 200),
    timestamp: new Date().toISOString()
  });
  if (activities.length > 300) activities = activities.slice(0, 300);
  saveDb();
}

async function ensureDefaultUsers() {
  let changed = false;
  if (ADMIN_USER && ADMIN_PASS) {
    // Sync admin account with current secret environment variables
    const existingAdmin = users[ADMIN_USER];
    if (!existingAdmin) {
      users[ADMIN_USER] = {
        username: ADMIN_USER,
        password: await bcrypt.hash(ADMIN_PASS, 10),
        isAdmin: true,
        displayName: 'Admin',
        status: 'offline',
        createdAt: new Date().toISOString(),
        lastSeen: new Date().toISOString(),
        banned: false
      };
      changed = true;
    } else {
      existingAdmin.isAdmin = true;
      existingAdmin.banned = false;
      const matches = await bcrypt.compare(ADMIN_PASS, existingAdmin.password);
      if (!matches) {
        existingAdmin.password = await bcrypt.hash(ADMIN_PASS, 10);
      }
      changed = true;
    }
  } else {
    console.warn('WARNING: ADMIN_USER and ADMIN_PASS environment variables are not set.');
  }
  if (changed) saveDb();
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  cookieHeader.split(';').forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx === -1) return;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  });
  return cookies;
}

function cookieOptions(req) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return {
    httpOnly: true,
    maxAge: 7 * 864e5,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps
  };
}

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  if (req.path === '/server.js' || req.path === '/package.json' || req.path === '/chatflow-db.json') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
});
app.use(express.static(__dirname));

function auth(req, res, next) {
  const token = req.cookies?.token || req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const u = users[decoded.username];
    if (!u || u.banned) return res.status(401).json({ error: 'Unauthorized' });
    req.user = { username: u.username, isAdmin: !!u.isAdmin, displayName: u.displayName };
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

function admin(req, res, next) {
  if (!req.user?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  next();
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

// ===== AUTH =====
app.post('/api/register', async (req, res, next) => {
  try {
    if (!settings.allowRegistration) return res.status(403).json({ error: 'Registration disabled' });
    const { username, password, displayName } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Username & password required' });
    }
    const key = username.toLowerCase().trim();
    if (!key || !password) return res.status(400).json({ error: 'Username & password required' });
    if (key.length < 3 || key.length > 32) return res.status(400).json({ error: 'Username must be 3-32 characters' });
    if (!/^[a-z0-9_.-]+$/.test(key)) {
      return res.status(400).json({ error: 'Username may only contain letters, numbers, _, ., -' });
    }
    if (password.length < 6) return res.status(400).json({ error: 'Password min 6 chars' });
    if (users[key]) return res.status(400).json({ error: 'Username already taken' });
    if ((ADMIN_USER && key === ADMIN_USER) || key === 'admin') return res.status(400).json({ error: 'Not allowed' });

    const cleanDisplay = typeof displayName === 'string' && displayName.trim()
      ? displayName.trim().slice(0, 50)
      : key;

    users[key] = {
      username: key,
      password: await bcrypt.hash(password, 10),
      isAdmin: false,
      displayName: cleanDisplay,
      status: 'offline',
      createdAt: new Date().toISOString(),
      lastSeen: new Date().toISOString(),
      banned: false
    };
    logActivity(key, 'register', `Registered as ${cleanDisplay}`);
    io.emit('user_list_updated');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/login', async (req, res, next) => {
  try {
    const rawUser = req.body?.username;
    const rawPass = req.body?.password;
    if (typeof rawUser !== 'string' || typeof rawPass !== 'string') {
      return res.status(400).json({ error: 'Username & password required' });
    }
    const key = rawUser.toLowerCase().trim();
    const user = users[key];
    if (!user) return res.status(401).json({ error: 'Invalid username or password' });
    if (user.banned) return res.status(403).json({ error: 'Account banned' });
    if (!(await bcrypt.compare(rawPass, user.password))) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    user.status = 'online';
    user.lastSeen = new Date().toISOString();
    logActivity(key, 'login', 'Signed in');

    const token = jwt.sign(
      { username: user.username, isAdmin: user.isAdmin, displayName: user.displayName },
      JWT_SECRET, { expiresIn: '7d' }
    );
    res.cookie('token', token, cookieOptions(req));
    res.json({
      success: true,
      token,
      user: { username: user.username, displayName: user.displayName, isAdmin: user.isAdmin }
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/logout', (req, res) => {
  const opts = cookieOptions(req);
  delete opts.maxAge;
  res.clearCookie('token', opts);
  res.json({ success: true });
});

app.get('/api/me', auth, (req, res) => {
  const u = users[req.user.username];
  res.json({ username: u.username, displayName: u.displayName, isAdmin: u.isAdmin, status: u.status });
});

app.post('/api/me/settings', auth, (req, res) => {
  const u = users[req.user.username];
  const { displayName } = req.body || {};
  if (typeof displayName === 'string' && displayName.trim()) {
    u.displayName = displayName.trim().slice(0, 50);
    logActivity(u.username, 'update_profile', `Updated display name to ${u.displayName}`);
    io.emit('user_list_updated');
  }
  res.json({ success: true, user: { username: u.username, displayName: u.displayName, isAdmin: u.isAdmin } });
});

// ===== CHAT =====
app.get('/api/users', auth, (req, res) => {
  res.json(Object.values(users)
    .filter(u => !u.banned && u.username !== req.user.username)
    .map(u => ({
      username: u.username,
      displayName: u.displayName,
      status: u.status,
      isAdmin: u.isAdmin,
      lastSeen: u.lastSeen
    })));
});

app.get('/api/messages', auth, (req, res) => {
  const me = req.user.username;
  res.json(messages
    .filter(m => m.to === 'all' || m.to === me || m.from === me)
    .slice(-200));
});

app.delete('/api/messages/:id', auth, (req, res) => {
  const idx = messages.findIndex(m => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Message not found' });
  const msg = messages[idx];
  if (msg.from !== req.user.username && !req.user.isAdmin) {
    return res.status(403).json({ error: 'Cannot delete another user\'s message' });
  }
  messages.splice(idx, 1);
  deletedMessages.unshift({
    id: msg.id,
    originalFrom: msg.from,
    originalFromDisplay: msg.fromDisplay,
    to: msg.to,
    content: msg.content,
    type: msg.type || 'text',
    deletedBy: req.user.username,
    deletedByDisplay: req.user.displayName,
    deletedAt: new Date().toISOString()
  });
  if (deletedMessages.length > 300) deletedMessages = deletedMessages.slice(0, 300);
  logActivity(req.user.username, 'delete_message', `Deleted message from @${msg.from}: "${String(msg.content || '').slice(0, 60)}"`);
  io.emit('message_deleted', { id: msg.id, deletedBy: req.user.username });
  res.json({ success: true });
});

// ===== ADMIN =====
app.get('/api/admin/users', auth, admin, (req, res) => {
  res.json(Object.values(users).map(u => ({
    username: u.username, displayName: u.displayName, isAdmin: u.isAdmin,
    status: u.status, createdAt: u.createdAt, lastSeen: u.lastSeen, banned: u.banned
  })));
});

app.post('/api/admin/ban', auth, admin, (req, res) => {
  const { username, ban } = req.body || {};
  const key = typeof username === 'string' ? username.toLowerCase().trim() : '';
  if (key === ADMIN_USER) return res.status(400).json({ error: 'Cannot ban admin' });
  if (!users[key]) return res.status(404).json({ error: 'User not found' });
  users[key].banned = !!ban;
  if (ban) users[key].status = 'offline';
  logActivity(req.user.username, ban ? 'ban_user' : 'unban_user', `@${key}`);
  if (ban) {
    io.to(key).emit('force_disconnect', { reason: 'You were banned by admin' });
    io.in(key).disconnectSockets(true);
  }
  io.emit('user_list_updated');
  res.json({ success: true });
});

app.delete('/api/admin/user/:u', auth, admin, (req, res) => {
  const u = (req.params.u || '').toLowerCase().trim();
  if (u === ADMIN_USER) return res.status(400).json({ error: 'Cannot delete admin' });
  if (!users[u]) return res.status(404).json({ error: 'Not found' });
  io.to(u).emit('force_disconnect', { reason: 'Your account was deleted by admin' });
  io.in(u).disconnectSockets(true);
  delete users[u];
  messages = messages.filter(m => m.from !== u && m.to !== u);
  logActivity(req.user.username, 'delete_user', `Deleted @${u}`);
  io.emit('user_list_updated');
  res.json({ success: true });
});

app.get('/api/admin/settings', auth, admin, (req, res) => res.json(settings));
app.post('/api/admin/settings', auth, admin, (req, res) => {
  const body = req.body || {};
  if (typeof body.appName === 'string' && body.appName.trim()) {
    settings.appName = body.appName.trim().slice(0, 50);
  }
  if (body.maxMessageLength !== undefined) {
    const parsed = parseInt(body.maxMessageLength, 10);
    if (!Number.isNaN(parsed)) {
      settings.maxMessageLength = Math.min(5000, Math.max(100, parsed));
    }
  }
  if (typeof body.allowRegistration === 'boolean') {
    settings.allowRegistration = body.allowRegistration;
  }
  if (typeof body.maintenanceMode === 'boolean') {
    settings.maintenanceMode = body.maintenanceMode;
  }
  logActivity(req.user.username, 'update_settings', `App: ${settings.appName}`);
  io.emit('settings_updated', settings);
  res.json({ success: true });
});

app.get('/api/admin/messages', auth, admin, (req, res) => res.json(messages.slice(-300)));

app.put('/api/admin/messages/:id', auth, admin, (req, res) => {
  const msg = messages.find(m => m.id === req.params.id);
  if (!msg) return res.status(404).json({ error: 'Message not found' });
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!content || content.length > settings.maxMessageLength) {
    return res.status(400).json({ error: 'Invalid message content' });
  }
  const oldContent = msg.content;
  msg.content = content;
  msg.editedByAdmin = true;
  msg.editedAt = new Date().toISOString();
  logActivity(req.user.username, 'rewrite_message', `Rewrote @${msg.from}'s message: "${String(oldContent).slice(0, 40)}" -> "${content.slice(0, 40)}"`);
  io.emit('message_updated', msg);
  res.json({ success: true, message: msg });
});

app.delete('/api/admin/messages', auth, admin, (req, res) => {
  const count = messages.length;
  messages.forEach(msg => {
    deletedMessages.unshift({
      id: msg.id,
      originalFrom: msg.from,
      originalFromDisplay: msg.fromDisplay,
      to: msg.to,
      content: msg.content,
      type: msg.type || 'text',
      deletedBy: req.user.username,
      deletedByDisplay: req.user.displayName,
      deletedAt: new Date().toISOString()
    });
  });
  if (deletedMessages.length > 300) deletedMessages = deletedMessages.slice(0, 300);
  messages = [];
  logActivity(req.user.username, 'clear_messages', `Cleared ${count} messages`);
  io.emit('messages_cleared');
  res.json({ success: true });
});

app.get('/api/admin/activities', auth, admin, (req, res) => {
  res.json(activities.slice(0, 200));
});

app.get('/api/admin/deleted-messages', auth, admin, (req, res) => {
  res.json(deletedMessages.slice(0, 200));
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }
  console.error('Unhandled server error:', err?.message || err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Internal server error' });
});

// ===== SOCKET =====
io.use((socket, next) => {
  try {
    const cookies = parseCookies(socket.handshake.headers?.cookie);
    const authHeader = socket.handshake.headers?.authorization;
    const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    const token = socket.handshake.auth?.token || bearerToken || cookies.token;
    if (!token) return next(new Error('Auth failed'));
    const decoded = jwt.verify(token, JWT_SECRET);
    const u = users[decoded.username];
    if (!u || u.banned) return next(new Error('Auth failed'));
    socket.user = { username: u.username, isAdmin: !!u.isAdmin, displayName: u.displayName };
    next();
  } catch {
    next(new Error('Auth failed'));
  }
});

io.on('connection', (socket) => {
  const uname = socket.user.username;
  const user = users[uname];
  if (!user || user.banned) {
    socket.emit('force_disconnect', { reason: 'Banned or invalid' });
    return socket.disconnect(true);
  }

  socket.join(uname);
  user.status = 'online';
  user.lastSeen = new Date().toISOString();
  saveDb();
  socket.broadcast.emit('user_status', { username: uname, status: 'online', displayName: user.displayName });

  socket.on('send_message', (data, cb) => {
    const currentUser = users[uname];
    if (!currentUser || currentUser.banned) {
      socket.emit('force_disconnect', { reason: 'Banned or invalid' });
      return socket.disconnect(true);
    }
    if (settings.maintenanceMode && !currentUser.isAdmin) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Maintenance mode active' });
      return socket.emit('error_msg', { error: 'Maintenance mode active' });
    }
    if (!data || typeof data !== 'object') return;

    const to = typeof data.to === 'string' && data.to.trim() ? data.to.trim() : 'all';
    if (to !== 'all' && (!users[to] || users[to].banned)) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Recipient not available' });
      return socket.emit('error_msg', { error: 'Recipient not available' });
    }

    const msgType = data.type === 'voice' ? 'voice' : 'text';
    let msg;

    if (msgType === 'voice') {
      if (typeof data.audio !== 'string' || !data.audio.startsWith('data:audio/') || data.audio.length > 3 * 1024 * 1024) {
        return socket.emit('error_msg', { error: 'Invalid or oversized voice message' });
      }
      msg = {
        id: uuidv4(),
        type: 'voice',
        from: uname,
        fromDisplay: currentUser.displayName,
        to,
        audio: data.audio,
        duration: Number(data.duration) || 0,
        content: '🎤 Voice message',
        timestamp: new Date().toISOString()
      };
      messages.push(msg);
      if (messages.length > 600) messages = messages.slice(-600);
      logActivity(uname, 'voice_message', `To ${to} (${msg.duration}s)`);
    } else {
      if (typeof data.content !== 'string') return;
      const content = data.content.trim();
      if (!content || content.length > settings.maxMessageLength) return;
      msg = {
        id: uuidv4(),
        type: 'text',
        from: uname,
        fromDisplay: currentUser.displayName,
        to,
        content,
        timestamp: new Date().toISOString()
      };
      messages.push(msg);
      if (messages.length > 600) messages = messages.slice(-600);
      logActivity(uname, 'send_message', `To ${to}: "${content.slice(0, 60)}"`);
    }

    if (msg.to !== 'all') {
      io.to(msg.to).emit('new_message', msg);
      io.to(uname).emit('new_message', msg);
    } else {
      io.emit('new_message', msg);
    }
    if (typeof cb === 'function') cb({ ok: true, msg });
  });

  socket.on('typing', (d) => {
    const currentUser = users[uname];
    if (!currentUser || currentUser.banned) return;
    const payload = { from: uname, displayName: currentUser.displayName };
    const to = typeof d?.to === 'string' ? d.to : 'all';
    if (to && to !== 'all') socket.to(to).emit('user_typing', payload);
    else socket.broadcast.emit('user_typing', payload);
  });

  socket.on('stop_typing', (d) => {
    const to = typeof d?.to === 'string' ? d.to : 'all';
    if (to && to !== 'all') socket.to(to).emit('user_stop_typing', { from: uname });
    else socket.broadcast.emit('user_stop_typing', { from: uname });
  });

  // ===== WEBRTC CALL SIGNALING =====
  socket.on('call_offer', (d) => {
    const currentUser = users[uname];
    if (!currentUser || currentUser.banned || !d?.to || d.to === 'all') return;
    if (!users[d.to] || users[d.to].banned) {
      return socket.emit('call_reject', { from: d.to, reason: 'User unavailable' });
    }
    logActivity(uname, 'call_offer', `${d.callType === 'video' ? 'Video' : 'Audio'} call to @${d.to}`);
    io.to(d.to).emit('call_offer', {
      from: uname,
      fromDisplay: currentUser.displayName,
      offer: d.offer,
      callType: d.callType === 'video' ? 'video' : 'audio'
    });
  });

  socket.on('call_answer', (d) => {
    if (!d?.to || d.to === 'all') return;
    io.to(d.to).emit('call_answer', { from: uname, answer: d.answer });
  });

  socket.on('call_ice', (d) => {
    if (!d?.to || d.to === 'all') return;
    io.to(d.to).emit('call_ice', { from: uname, candidate: d.candidate });
  });

  socket.on('call_reject', (d) => {
    if (!d?.to || d.to === 'all') return;
    io.to(d.to).emit('call_reject', { from: uname, reason: d.reason || 'Declined' });
  });

  socket.on('call_end', (d) => {
    if (!d?.to || d.to === 'all') return;
    io.to(d.to).emit('call_end', { from: uname });
  });

  socket.on('disconnect', () => {
    const room = io.sockets.adapter.rooms.get(uname);
    if (!room || room.size === 0) {
      if (users[uname]) {
        users[uname].status = 'offline';
        users[uname].lastSeen = new Date().toISOString();
        saveDb();
        socket.broadcast.emit('user_status', {
          username: uname,
          status: 'offline',
          displayName: users[uname].displayName
        });
      }
    }
  });
});

// Start
server.on('error', (err) => {
  console.error('Server error:', err.message);
  process.exit(1);
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err);
});

function shutdown() {
  saveDb();
  io.close(() => {
    server.close(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

ensureDefaultUsers().then(() => {
  server.listen(PORT, () => {
    console.log('\n=================================');
    console.log('  messegex Live Server Running');
    console.log('  http://localhost:' + PORT);
    console.log('=================================');
    console.log('  ADMIN: admin / Admin@Secret2024!');
    console.log('  USER1: user1 / User@123456');
    console.log('=================================\n');
  });
}).catch((err) => {
  console.error('Failed to initialize server:', err);
  process.exit(1);
});
