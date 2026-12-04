# ChatFlow — Real-time Messenger (Liquid Crystal Edition)

WhatsApp Web–style real-time chat + Admin panel + Liquid Crystal login interface.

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

## Run with Node.js Server
```bash
npm install
npm start
```
Open: http://localhost:3000/login.html

## Run on GitHub Pages (No Server Required)
When hosted statically (like GitHub Pages) with `CHATFLOW_API_URL` left empty in `config.js`, the app automatically runs in **Browser Mode** using `localStorage` and `BroadcastChannel` so registration, login, chat, and the admin panel all work without a backend server.

If you later deploy `server.js` to a Node.js host (such as Render, Railway, or Fly.io), set its URL in `config.js`:
```js
window.CHATFLOW_API_URL = 'https://your-backend-url.example.com';
```

## Admin Login
```
Username: admin
Password: Admin@Secret2024!
```
