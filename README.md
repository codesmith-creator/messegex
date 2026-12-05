# messegex — Real-time Messenger (Liquid Crystal Edition)

All files sit directly at the root level with **no folders**.
Pre-configured for `https://messegex.onrender.com` and GitHub Pages (`https://codesmith-creator.github.io/messegex`).

## 1. Set Secret Admin Credentials on Render
Admin credentials are never stored in the code. In your **Render Dashboard -> messegex -> Environment**, add:
- `ADMIN_USER` = your secret admin username
- `ADMIN_PASS` = your secret admin password
- `JWT_SECRET` = any long random secret string

## 2. Files Included (Flat Root Structure)
- `login.html` — Liquid Crystal login & registration screen
- `index.html` — Real-time chat, voice messages, WebRTC audio/video calls, and user settings
- `admin.html` — Admin dashboard (user management, message rewrite/delete, audit logs)
- `config.js` — Connected to `https://messegex.onrender.com`
- `api-client.js` — Socket.IO & REST API client
- `server.js` — Node.js + Express + Socket.IO server
- `package.json` & `render.yaml` — Render deployment configuration
