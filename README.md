# messegex

Full-stack messaging web application configured for GitHub Pages (`https://codesmith-creator.github.io/messegex/`) and Render (`https://messegex.onrender.com`).

## Included Files
- `index.html` — Main chat interface
- `login.html` — User and admin sign-in page (`admin` / `admin123`)
- `settings.html` — Display name and backend URL settings
- `admin.html` — Admin dashboard for message stats and clearing logs
- `api-client.js` — Shared frontend API client talking to `window.CHATFLOW_API_URL`
- `config.js` — Sets `window.CHATFLOW_API_URL = "https://messegex.onrender.com"`
- `server.js` — Express API server with CORS enabled
- `package.json` — Node.js dependencies and `npm start` script
- `render.yaml` — Render web service blueprint configuration
