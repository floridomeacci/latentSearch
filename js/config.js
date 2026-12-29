/* ==========================================
   LatentSearch — API Base Configuration
   ==========================================
   The API (server.py) runs on its own host. When the site is opened
   locally, server.py serves both, so calls go to the same origin.
   ========================================== */

window.API_BASE = ['localhost', '127.0.0.1'].includes(location.hostname)
    ? ''
    : 'https://api.latentsearch.net';
