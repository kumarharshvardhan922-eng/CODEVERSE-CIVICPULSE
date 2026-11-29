# CivicPulse Frontend

Pure vanilla HTML, CSS, and JavaScript client with zero build step required.

## Configuration

The backend API endpoint is configured exclusively in `config.js`:

```js
window.CIVICPULSE_CONFIG = {
  API_BASE_URL: "http://localhost:4000/api/v1"
};
```

For CI/CD static hosting (Vercel, Netlify, Cloudflare Pages), set the `API_BASE_URL` environment variable and run:

```bash
node scripts/write-config.js
```

## Local Preview

Serve `/frontend` with any static file server (must match `FRONTEND_URL` in backend `.env`, e.g. `http://localhost:3000`):

```bash
npx serve -l 3000 .
```
