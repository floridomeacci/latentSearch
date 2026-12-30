// Match the generated site addresses handled locally by _SITE_PATH in server.py.
const sitePath = /^\/(?![^/]*\.(?:py|md|txt|xml|json|php|js|css|env|html?|ico|map|ya?ml|sql|db|log|zip|gz|svg|png|jpe?g|webp|aspx?|jsp|bak)$)[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/.*)?$/i;

// Keep in step with vercel.json; tests/cloudflare.test.js compares them.
export const securityHeaders = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://challenges.cloudflare.com; frame-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://api.latentsearch.net https://www.latentsearch.net; connect-src 'self' https://api.latentsearch.net https://cdn.jsdelivr.net; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "microphone=(), camera=(), geolocation=()",
};

/** Pass a static file on with the security headers added. */
async function serve(request, env) {
    const found = await env.ASSETS.fetch(request);
    const response = new Response(found.body, found);
    for (const [name, value] of Object.entries(securityHeaders)) response.headers.set(name, value);
    // Vercel adds this one by itself
    response.headers.set('Strict-Transport-Security', 'max-age=63072000');
    return response;
}

export default {
    fetch(request, env) {
        const url = new URL(request.url);
        if (url.hostname === 'latentsearch.net') {
            url.host = 'www.latentsearch.net';
            url.protocol = 'https:';
            return Response.redirect(url, 307);
        }
        // The API only answers the https site. Local development stays on http.
        if (url.protocol === 'http:' && url.hostname === 'www.latentsearch.net') {
            url.protocol = 'https:';
            return Response.redirect(url, 308);
        }
        // Fetch the underlying HTML asset without redirecting Google's verification URL.
        if (url.pathname === '/googlee214b0468903b59d.html') {
            url.pathname = '/googlee214b0468903b59d';
            return serve(new Request(url, request), env);
        }
        if (sitePath.test(url.pathname)) {
            url.pathname = '/search';
            return serve(new Request(url, request), env);
        }
        return serve(request, env);
    },
};
