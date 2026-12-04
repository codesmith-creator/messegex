# ChatFlow — Real-time Messenger (Liquid Crystal Edition)

Real-time messaging, voice chat messages, WebRTC audio & video calls, user settings with MP3 touch sounds, long-press delete, Admin panel (rewrite messages, activity logs, deleted message audit), and Liquid Crystal login interface.

All user accounts, messages, deleted-message logs, and activity logs are stored on the online server (`chatflow-db.json`, with no `data/` folder)—no user data is stored locally in `localStorage`.

## Deploy Online Server
1. Deploy this folder to a Node.js host such as **Render** (using `render.yaml`), **Railway**, or **Fly.io** (`npm install && npm start`).
2. Set your live server URL in `config.js`:
   ```js
   window.CHATFLOW_API_URL = 'https://your-live-server.onrender.com';
   ```
3. Push the updated files to GitHub Pages.

## Run Locally
```bash
npm install
npm start
```
Open: http://localhost:3000/login.html

## Default Logins
- **Admin:** `admin` / `Admin@Secret2024!`
- **User:** `user1` / `User@123456`
