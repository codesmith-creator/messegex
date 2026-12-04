# ChatFlow — Real-time Messenger (Liquid Crystal Edition)

Real-time messaging, voice chat messages, WebRTC audio & video calls, user settings with MP3 touch sounds, long-press delete, Admin panel (rewrite messages, activity logs, deleted message audit), and Liquid Crystal login interface.

## Deploy Live Server (Required for Chatting Between Different Devices)
1. Deploy this folder to a Node.js host such as **Render** (using the included `render.yaml`), **Railway**, or **Fly.io** (`npm install && npm start`).
2. Copy your live server URL (e.g. `https://chatflow-server.onrender.com`) into `config.js`:
   ```js
   window.CHATFLOW_API_URL = 'https://chatflow-server.onrender.com';
   ```
3. Push the updated files to GitHub Pages. All users will now connect to the live server in real time, and server data is saved automatically to `chatflow-db.json` (no `data/` folder).

## Run Locally
```bash
npm install
npm start
```
Open: http://localhost:3000/login.html

## Default Logins
- **Admin:** `admin` / `Admin@Secret2024!`
- **User:** `user1` / `User@123456`
