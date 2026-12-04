const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const ADMIN_USER = process.env.ADMIN_USER || "Aa";
const ADMIN_PASS = process.env.ADMIN_PASS || "11";
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(24).toString("hex");

app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
  })
);
app.use(express.json());
app.use(express.static(path.join(__dirname)));

let nextId = 1;
const messages = [];
let appSettings = {
  appName: "messegex",
  theme: "crystal-liquid-whatsapp"
};

function signToken(payloadObj) {
  const body = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(body)
    .digest("base64url");
  if (sig !== expected) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const user = verifyToken(token);
  if (!user || user.role !== "admin") {
    return res.status(401).json({ error: "Admin authorization required." });
  }
  req.user = user;
  next();
}

app.get("/health", (req, res) => {
  res.status(200).json({ status: "online", timestamp: Date.now() });
});

app.post("/api/login", (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: "Enter username and password." });
  }

  const cleanUser = String(username).trim();
  const cleanPass = String(password);

  if (cleanUser === ADMIN_USER) {
    if (cleanPass !== ADMIN_PASS) {
      return res.status(401).json({ error: "Wrong admin password." });
    }
    const adminProfile = { username: ADMIN_USER, role: "admin" };
    return res.json({ token: signToken(adminProfile), user: adminProfile });
  }

  const userProfile = { username: cleanUser, role: "user" };
  res.json({ token: signToken(userProfile), user: userProfile });
});

app.get("/api/messages", (req, res) => {
  const since = Number(req.query.since || 0);
  const filtered = since > 0 ? messages.filter((m) => m.id > since) : messages;
  res.json({ messages: filtered });
});

app.post("/api/chat", (req, res) => {
  const { message, sender } = req.body || {};
  if (!message || typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ error: "Message is required." });
  }

  const entry = {
    id: nextId++,
    sender: (sender || "User").trim(),
    text: message.trim(),
    timestamp: new Date().toISOString()
  };

  messages.push(entry);
  res.json({ ok: true, message: entry });
});

app.get("/api/settings", (req, res) => {
  res.json({ settings: appSettings });
});

app.post("/api/settings", (req, res) => {
  appSettings = Object.assign({}, appSettings, req.body || {});
  res.json({ ok: true, settings: appSettings });
});

app.get("/api/admin/overview", requireAdmin, (req, res) => {
  res.json({
    status: "Online",
    totalMessages: messages.length,
    settings: appSettings,
    recentMessages: messages.slice(-15)
  });
});

app.post("/api/admin/clear", requireAdmin, (req, res) => {
  messages.length = 0;
  res.json({ ok: true, totalMessages: 0 });
});

app.listen(PORT, () => {
  console.log(`messegex server running on port ${PORT}`);
});
