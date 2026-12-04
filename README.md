# messegex (Crystal Liquid Edition)

Full-stack messaging app configured for GitHub Pages (`https://codesmith-creator.github.io/messegex/`) and Render (`https://messegex.onrender.com`).

## Security & Secrets Fix
- Secrets (`ADMIN_SECRET` and `SESSION_SECRET`) are read from Render Environment Variables instead of being hardcoded in public GitHub files.
- Admin endpoints (`/api/admin/overview` and `/api/admin/clear`) verify HMAC-signed Bearer tokens.
- Set your own `ADMIN_SECRET` in **Render Dashboard > messegex > Environment**.

## Included Files
- `index.html`, `login.html`, `settings.html`, `admin.html` (Crystal Liquid glassmorphism UI)
- `api-client.js`, `config.js`
- `server.js`, `package.json`, `render.yaml`
