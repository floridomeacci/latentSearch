/* ==========================================
   LatentSearch — is this a person?
   Making something new costs money, so the API first wants a Cloudflare Turnstile check.
   It runs out of sight; only when Cloudflare is unsure does a checkbox appear.
   Things that were already made never need it.
   ========================================== */
(function () {
    const API = window.API_BASE || '', KEY = 'latentsearch-checked', FRESH = 6 * 60 * 60 * 1000;
    const FAILED = "We couldn't check that you're human. If you use an ad blocker, allow challenges.cloudflare.com and try again.";

    function load() {
        return new Promise((done, fail) => {
            if (window.turnstile) return done();
            const script = document.createElement('script');
            script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
            script.onload = () => done();
            script.onerror = () => { script.remove(); fail(new Error(FAILED)); };
            document.head.append(script);
        });
    }

    /** Get a token from Cloudflare. When it needs a click, a quiet check gives up and leaves that for later. */
    async function solve(quiet) {
        await load();
        const box = document.createElement('div');
        box.className = 'human-check';
        box.hidden = true;
        box.innerHTML = `<div role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="human-title">
            <button type="button" aria-label="Close">✕</button>
            <h2 id="human-title">Are you human?</h2>
            <p>One quick check, then we make your results.</p>
            <div class="human-widget"></div>
        </div>`;
        const widget = box.querySelector('.human-widget'), close = box.querySelector('button'), before = document.activeElement;
        document.body.append(box);
        let id;
        try {
            return await new Promise((done, fail) => {
                const give = () => { fail(new Error(FAILED)); return true; };
                setTimeout(give, 90_000);
                close.onclick = () => fail(new Error('Tick the box so we know you are human, then your results are made.'));
                box.onkeydown = e => { if (e.key === 'Escape') close.click(); };
                id = window.turnstile.render(widget, {
                    sitekey: window.TURNSTILE_SITEKEY, action: 'make', theme: 'dark', appearance: 'interaction-only',
                    'before-interactive-callback': () => { if (quiet) return give(); box.hidden = false; box.firstElementChild.focus(); },
                    callback: done, 'error-callback': give, 'unsupported-callback': give,
                });
            });
        } finally {
            if (id) window.turnstile.remove(id);
            const wasOpen = !box.hidden;
            box.remove();
            if (wasOpen) before?.focus?.({ preventScroll: true });
        }
    }

    async function pass(quiet) {
        const reply = await fetch(`${API}/api/human`, { method: 'POST', body: JSON.stringify({ token: await solve(quiet) }) });
        if (!reply.ok) throw new Error(FAILED);
        try { sessionStorage.setItem(KEY, Date.now()); } catch (_err) { /* storage unavailable */ }
    }

    /** Do the check once, also when several things ask for it at the same time. */
    let ahead = null, asked = null;
    function check() {
        asked ??= (ahead || Promise.reject()).catch(() => pass(false)).finally(() => { asked = null; ahead = null; });
        return asked;
    }

    /** fetch(), but when the API wants to know if this is a person, it checks that and asks again. */
    window.askApi = async function (url, options) {
        const reply = await fetch(url, options);
        if (reply.status !== 401) return reply;
        await check();
        return fetch(url, options);
    };

    // Ahead of time, so the first search doesn't have to wait
    let last = 0;
    try { last = +sessionStorage.getItem(KEY); } catch (_err) { /* storage unavailable */ }
    if (API && Date.now() - last > FRESH) {
        ahead = pass(true);
        ahead.catch(() => { /* asked again when it matters */ });
    }
})();
