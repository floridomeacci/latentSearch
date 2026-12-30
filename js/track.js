/* ==========================================
   LatentSearch — what visitors do
   Tells our own server what is clicked and how long a screen is looked at.
   No cookies, nothing stored in the browser, no other companies.
   ========================================== */
(function () {
    const LONGEST = 10 * 60 * 1000; // someone who left the tab open is not reading
    let screen = null; // { what, url, search }
    let since = 0;

    function send(type, data = {}) {
        try { navigator.sendBeacon(`${window.API_BASE || ''}/api/event`, JSON.stringify({ type, ...data })); }
        catch (_err) { /* never in the visitor's way */ }
    }

    /** Report the time since the last call, if the screen was visible. */
    function flush() {
        const ms = since ? Math.min(Math.round(performance.now() - since), LONGEST) : 0;
        since = 0;
        if (screen && ms > 500) send('time', { ...screen, ms });
    }

    const resume = () => { since = document.visibilityState === 'visible' ? performance.now() : 0; };

    window.Track = {
        send,
        /** The visitor is now looking at something else. */
        show(what, about = {}) {
            flush();
            screen = { what, ...about };
            resume();
        },
    };

    document.addEventListener('visibilitychange', () => { flush(); resume(); });
    addEventListener('pagehide', flush);
    addEventListener('pageshow', e => { if (e.persisted) resume(); });

    const page = location.pathname.replace(/\.html$/, '');
    if (page === '/' || page === '/index') Track.show('home');
    else if (['/about', '/privacy', '/images'].includes(page)) Track.show('info');

    // Someone arriving from elsewhere, not a click within the site or a reload
    const arrived = performance.getEntriesByType('navigation')[0]?.type === 'navigate';
    const inside = document.referrer && new URL(document.referrer).host === location.host;
    if (arrived && !inside) {
        send('visit', {
            from: document.referrer, language: navigator.language, phone: matchMedia('(max-width: 640px)').matches,
            what: page === '/' ? 'home' : page === '/search' ? 'results' : screen ? 'info' : 'site',
        });
    }
})();
