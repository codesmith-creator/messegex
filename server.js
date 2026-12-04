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
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = 3000;
const JWT_SECRET = 'super-secret-jwt-key-2024';
const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = 'Admin@Secret2024!';

const DATA_DIR = './data';
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);

const USERS_FILE = './data/users.json';
const MESSAGES_FILE = './data/messages.json';
const SETTINGS_FILE = './data/settings.json';

function loadJSON(file, def) {
  try { if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file)); } catch(e){}
  return def;
}
function saveJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

let users = loadJSON(USERS_FILE, {});
let messages = loadJSON(MESSAGES_FILE, []);
let settings = loadJSON(SETTINGS_FILE, {
  appName: 'ChatFlow', maxMessageLength: 2000, allowRegistration: true, maintenanceMode: false
});

async function ensureAdmin() {
  if (!users.admin) {
    users.admin = {
      username: 'admin',
      password: await bcrypt.hash(ADMIN_PASSWORD, 10),
      isAdmin: true,
      displayName: 'Administrator',
      status: 'online',
      createdAt: new Date().toISOString(),
      lastSeen: new Date().toISOString(),
      banned: false
    };
    saveJSON(USERS_FILE, users);
  }
}

app.use(express.json());
app.use(cookieParser());
app.use(express.static(__dirname));

function auth(req, res, next) {
  const token = req.cookies.token || req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Invalid token' }); }
}
function adminOnly(req, res, next) {
  if (!req.user?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  next();
}

// Auth
app.post('/api/register', async (req, res) => {
  if (!settings.allowRegistration) return res.status(403).json({ error: 'Registration disabled' });
  const { username, password, displayName } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Required' });
  const key = username.toLowerCase();
  if (users[key]) return res.status(400).json({ error: 'Username taken' });
  users[key] = {
    username: key,
    password: await bcrypt.hash(password, 10),
    isAdmin: false,
    displayName: displayName || username,
    status: 'offline',
    createdAt: new Date().toISOString(),
    lastSeen: new Date().toISOString(),
    banned: false
  };
  saveJSON(USERS_FILE, users);
  res.json({ success: true });
});

app.post('/api/login', async (req, res) => {
  const user = users[req.body.username?.toLowerCase()];
  if (!user || user.banned) return res.status(401).json({ error: 'Invalid credentials' });
  if (!(await bcrypt.compare(req.body.password, user.password))) return res.status(401).json({ error: 'Invalid credentials' });
  user.status = 'online';
  user.lastSeen = new Date().toISOString();
  saveJSON(USERS_FILE, users);
  const token = jwt.sign({ username: user.username, isAdmin: user.isAdmin, displayName: user.displayName }, JWT_SECRET, { expiresIn: '7d' });
  res.cookie('token', token, { httpOnly: true, maxAge: 7*24*60*60*1000 });
  res.json({ success: true, user: { username: user.username, displayName: user.displayName, isAdmin: user.isAdmin }, token });
});

app.post('/api/logout', (req, res) => { res.clearCookie('token'); res.json({ success: true }); });
app.get('/api/me', auth, (req, res) => {
  const u = users[req.user.username];
  if (!u || u.banned) return res.status(401).json({ error: 'Unauthorized' });
  res.json({ username: u.username, displayName: u.displayName, isAdmin: u.isAdmin, status: u.status });
});

// Chat
app.get('/api/users', auth, (req, res) => {
  res.json(Object.values(users).filter(u => !u.banned && u.username !== req.user.username)
    .map(u => ({ username: u.username, displayName: u.displayName, status: u.status, isAdmin: u.isAdmin })));
});
app.get('/api/messages', auth, (req, res) => {
  const me = req.user.username;
  res.json(messages.filter(m => !m.to || m.to === me || m.from === me || m.to === 'all').slice(-150));
});

// Admin
app.get('/api/admin/users', auth, adminOnly, (req, res) => {
  res.json(Object.values(users).map(u => ({
    username: u.username, displayName: u.displayName, isAdmin: u.isAdmin,
    status: u.status, createdAt: u.createdAt, lastSeen: u.lastSeen, banned: u.banned
  })));
});
app.post('/api/admin/ban', auth, adminOnly, (req, res) => {
  const { username, ban } = req.body;
  if (username === 'admin') return res.status(400).json({ error: 'Cannot ban admin' });
  if (!users[username]) return res.status(404).json({ error: 'Not found' });
  users[username].banned = !!ban;
  saveJSON(USERS_FILE, users);
  io.to(username).emit('force_disconnect', { reason: ban ? 'Banned' : 'Unbanned' });
  res.json({ success: true });
});
app.delete('/api/admin/user/:username', auth, adminOnly, (req, res) => {
  if (req.params.username === 'admin') return res.status(400).json({ error: 'Cannot delete admin' });
  delete users[req.params.username];
  messages = messages.filter(m => m.from !== req.params.username && m.to !== req.params.username);
  saveJSON(USERS_FILE, users);
  saveJSON(MESSAGES_FILE, messages);
  res.json({ success: true });
});
app.get('/api/admin/settings', auth, adminOnly, (req, res) => res.json(settings));
app.post('/api/admin/settings', auth, adminOnly, (req, res) => {
  Object.assign(settings, req.body);
  saveJSON(SETTINGS_FILE, settings);
  io.emit('settings_updated', settings);
  res.json({ success: true });
});
app.get('/api/admin/messages', auth, adminOnly, (req, res) => res.json(messages.slice(-300)));
app.delete('/api/admin/messages', auth, adminOnly, (req, res) => {
  messages = [];
  saveJSON(MESSAGES_FILE, messages);
  io.emit('messages_cleared');
  res.json({ success: true });
});

// Socket
io.use((socket, next) => {
  try { socket.user = jwt.verify(socket.handshake.auth.token, JWT_SECRET); next(); }
  catch { next(new Error('Auth error')); }
});

io.on('connection', (socket) => {
  const username = socket.user.username;
  const user = users[username];
  if (!user || user.banned) return socket.disconnect(true);

  socket.join(username);
  user.status = 'online';
  saveJSON(USERS_FILE, users);
  socket.broadcast.emit('user_status', { username, status: 'online', displayName: user.displayName });

  socket.on('send_message', (data) => {
    if (settings.maintenanceMode && !user.isAdmin) return;
    const content = (data.content || '').trim();
    if (!content) return;
    const msg = {
      id: uuidv4(), from: username, fromDisplay: user.displayName,
      to: data.to || 'all', content, timestamp: new Date().toISOString()
    };
    messages.push(msg);
    if (messages.length > 500) messages = messages.slice(-500);
    saveJSON(MESSAGES_FILE, messages);
    if (msg.to !== 'all') {
      io.to(msg.to).emit('new_message', msg);
      socket.emit('new_message', msg);
    } else io.emit('new_message', msg);
  });

  socket.on('typing', d => {
    if (d.to && d.to !== 'all') socket.to(d.to).emit('user_typing', { from: username, displayName: user.displayName });
    else socket.broadcast.emit('user_typing', { from: username, displayName: user.displayName });
  });
  socket.on('stop_typing', d => {
    if (d.to && d.to !== 'all') socket.to(d.to).emit('user_stop_typing', { from: username });
    else socket.broadcast.emit('user_stop_typing', { from: username });
  });
  socket.on('disconnect', () => {
    if (users[username]) {
      users[username].status = 'offline';
      users[username].lastSeen = new Date().toISOString();
      saveJSON(USERS_FILE, users);
    }
    socket.broadcast.emit('user_status', { username, status: 'offline' });
  });
});

ensureAdmin().then(() => {
  server.listen(PORT, () => {
    console.log('\nChatFlow running → http://localhost:3000');
    console.log('Admin → admin / Admin@Secret2024!\n');
  });
});