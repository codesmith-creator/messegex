const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// Secrets loaded from environment variables (never hardcoded in public repo)
const ADMIN_SECRET = process.env.ADMIN_SECRET || "change-me-in-render";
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

const messages = [];
let appSettings = {
  appName: "messegex",
  theme: "crystal-liquid"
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
    return res.status(401).json({ error: "Valid admin token required." });
  }
  req.user = user;
  next();
}

app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok", service: "messegex" });
});

app.post("/api/login", (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: "Username and password are required." });
  }

  const cleanUser = String(username).trim();
  const isAdminAttempt = cleanUser.toLowerCase() === "admin";

  if (isAdminAttempt) {
    if (password !== ADMIN_SECRET) {
      return res.status(401).json({ error: "Invalid admin secret." });
    }
    const user = { username: "admin", role: "admin" };
    return res.json({ token: signToken(user), user });
  }

  const user = { username: cleanUser, role: "user" };
  res.json({ token: signToken(user), user });
});

app.get("/api/messages", (req, res) => {
  res.json({ messages });
});

app.post("/api/chat", (req, res) => {
  const { message, sender } = req.body || {};
  if (!message || typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ error: "Message is required." });
  }

  const cleanMsg = message.trim();
  const cleanSender = (sender || "Guest").trim();

  messages.push({
    sender: cleanSender,
    text: cleanMsg,
    role: "user",
    timestamp: new Date().toISOString()
  });

  const replyText = `messegex (${cleanSender}): ${cleanMsg}`;
  messages.push({
    sender: "messegex",
    text: replyText,
    role: "bot",
    timestamp: new Date().toISOString()
  });

  res.json({ reply: replyText });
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
    secretConfigured: Boolean(process.env.ADMIN_SECRET),
    settings: appSettings,
    recentMessages: messages.slice(-10)
  });
});

app.post("/api/admin/clear", requireAdmin, (req, res) => {
  messages.length = 0;
  res.json({ ok: true, totalMessages: 0 });
});

app.listen(PORT, () => {
  console.log(`messegex server running on port ${PORT}`);
});
