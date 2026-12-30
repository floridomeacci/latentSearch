/* ==========================================
   LatentSearch — API Base Configuration
   ==========================================
   The API (server.py) runs on its own host. When the site is opened
   locally, server.py serves both, so calls go to the same origin.
   ========================================== */

window.API_BASE = ['localhost', '127.0.0.1'].includes(location.hostname)
    ? ''
    : 'https://api.latentsearch.net';

// Public by design; the matching secret is only on the API server. Locally: Cloudflare's test key that always passes.
window.TURNSTILE_SITEKEY = window.API_BASE ? '0x4AAAAAAHKJlS0nr7wTV44S' : '1x00000000000000000000AA';
