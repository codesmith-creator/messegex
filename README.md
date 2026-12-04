# WhatsApp Clone — Real-time Messenger

Exact WhatsApp Web style design + real-time chat + Admin panel.

## Files
```
ChatFlow/
├── server.js
├── package.json
├── config.js
├── login.html
├── index.html
├── admin.html
└── README.md
```

## Run Locally
```bash
npm install
npm start
```
Open: http://localhost:3000/login.html

## Hosting on GitHub Pages
GitHub Pages only serves static files and cannot run `server.js`. Deploy `server.js` to a Node.js host (such as Render, Railway, or Fly.io), then set your backend URL in `config.js`:
```js
window.CHATFLOW_API_URL = 'https://your-backend-url.example.com';
```

## Admin Login
```
Username: admin
Password: Admin@Secret2024!
```
