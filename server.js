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
  cors: {
    origin: true,
    credentials: true
  }
});

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'whatsapp-secret-key-2024-change-me';
const ADMIN_USER = 'admin';
const ADMIN_PASS = 'Admin@Secret2024!';

const DATA = path.join(__dirname, 'data');
if (!fs.existsSync(DATA)) fs.mkdirSync(DATA, { recursive: true });

const UFILE = path.join(DATA, 'users.json');
const MFILE = path.join(DATA, 'messages.json');
const SFILE = path.join(DATA, 'settings.json');

function load(f, d) {
  try {
    if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (err) {
    console.error('Failed to load', f, err.message);
  }
  return d;
}

function save(f, d) {
  const tmp = f + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(d, null, 2));
    fs.renameSync(tmp, f);
  } catch (err) {
    console.error('Failed to save', f, err.message);
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
  }
}

let users = load(UFILE, {});
let messages = load(MFILE, []);
let settings = load(SFILE, {
  appName: 'WhatsApp',
  maxMessageLength: 2000,
  allowRegistration: true,
  maintenanceMode: false
});

async function ensureAdmin() {
  if (!users[ADMIN_USER]) {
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
    save(UFILE, users);
  }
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
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  if (req.path.startsWith('/data') || req.path === '/server.js' || req.path === '/package.json') {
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
    if (key === ADMIN_USER) return res.status(400).json({ error: 'Not allowed' });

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
    save(UFILE, users);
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
    save(UFILE, users);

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
  save(UFILE, users);
  if (ban) {
    io.to(key).emit('force_disconnect', { reason: 'You were banned by admin' });
    io.in(key).disconnectSockets(true);
  }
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
  save(UFILE, users);
  save(MFILE, messages);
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
  save(SFILE, settings);
  io.emit('settings_updated', settings);
  res.json({ success: true });
});

app.get('/api/admin/messages', auth, admin, (req, res) => res.json(messages.slice(-300)));
app.delete('/api/admin/messages', auth, admin, (req, res) => {
  messages = [];
  save(MFILE, messages);
  io.emit('messages_cleared');
  res.json({ success: true });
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
  save(UFILE, users);
  socket.broadcast.emit('user_status', { username: uname, status: 'online', displayName: user.displayName });

  socket.on('send_message', (data) => {
    const currentUser = users[uname];
    if (!currentUser || currentUser.banned) {
      socket.emit('force_disconnect', { reason: 'Banned or invalid' });
      return socket.disconnect(true);
    }
    if (settings.maintenanceMode && !currentUser.isAdmin) {
      return socket.emit('error_msg', { error: 'Maintenance mode active' });
    }
    if (!data || typeof data.content !== 'string') return;
    const content = data.content.trim();
    if (!content || content.length > settings.maxMessageLength) return;

    const to = typeof data.to === 'string' && data.to.trim() ? data.to.trim() : 'all';
    if (to !== 'all' && (!users[to] || users[to].banned)) {
      return socket.emit('error_msg', { error: 'Recipient not available' });
    }

    const msg = {
      id: uuidv4(),
      from: uname,
      fromDisplay: currentUser.displayName,
      to,
      content,
      timestamp: new Date().toISOString()
    };
    messages.push(msg);
    if (messages.length > 600) messages = messages.slice(-600);
    save(MFILE, messages);

    if (msg.to !== 'all') {
      io.to(msg.to).emit('new_message', msg);
      socket.emit('new_message', msg);
    } else {
      io.emit('new_message', msg);
    }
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

  socket.on('disconnect', () => {
    const room = io.sockets.adapter.rooms.get(uname);
    if (!room || room.size === 0) {
      if (users[uname]) {
        users[uname].status = 'offline';
        users[uname].lastSeen = new Date().toISOString();
        save(UFILE, users);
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
  io.close(() => {
    server.close(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

ensureAdmin().then(() => {
  server.listen(PORT, () => {
    console.log('\n=================================');
    console.log('  WhatsApp Clone Running');
    console.log('  http://localhost:' + PORT);
    console.log('=================================');
    console.log('  ADMIN LOGIN:');
    console.log('  User: admin');
    console.log('  Pass: Admin@Secret2024!');
    console.log('=================================\n');
  });
}).catch((err) => {
  console.error('Failed to initialize server:', err);
  process.exit(1);
});
