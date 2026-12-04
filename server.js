const express = require("express");
const cors = require("cors");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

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
  allowGuests: true
};

app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok", service: "messegex" });
});

app.post("/api/login", (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: "Username and password are required." });
  }
  const isAdmin = username.toLowerCase() === "admin" && password === "admin123";
  if (username.toLowerCase() === "admin" && !isAdmin) {
    return res.status(401).json({ error: "Invalid admin password." });
  }
  const user = {
    username,
    role: isAdmin ? "admin" : "user"
  };
  const token = Buffer.from(`${username}:${user.role}`).toString("base64");
  res.json({ token, user });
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

  const replyText = `Server (${cleanSender}): ${cleanMsg}`;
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

app.get("/api/admin/overview", (req, res) => {
  res.json({
    status: "Online",
    totalMessages: messages.length,
    settings: appSettings,
    recentMessages: messages.slice(-10)
  });
});

app.post("/api/admin/clear", (req, res) => {
  messages.length = 0;
  res.json({ ok: true, totalMessages: 0 });
});

app.listen(PORT, () => {
  console.log(`messegex server running on port ${PORT}`);
});
