# ChatFlow — Real-time Messenger (Liquid Crystal Edition)

Real-time messaging, voice chat messages, WebRTC audio & video calls, Admin panel, and Liquid Crystal login interface.

## Files
```
ChatFlow/
├── server.js
├── package.json
├── config.js
├── local-backend.js
├── login.html
├── index.html
├── admin.html
└── README.md
```

## Run Live Server Locally
```bash
npm install
npm start
```
Open: http://localhost:3000/login.html

## Connect Live Server to GitHub Pages
Deploy `server.js` and `package.json` to a Node.js host (such as Render, Railway, or Fly.io), then set your live server URL in `config.js`:
```js
window.CHATFLOW_API_URL = 'https://your-live-server.onrender.com';
```
When `CHATFLOW_API_URL` is left empty on static hosting, the app automatically runs in Browser Mode (`localStorage` + `BroadcastChannel`).

## Default Logins
- **Admin:** `admin` / `Admin@Secret2024!`
- **User:** `user1` / `User@123456`
