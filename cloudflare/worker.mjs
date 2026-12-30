// Match the generated site addresses handled locally by _SITE_PATH in server.py.
const sitePath = /^\/(?![^/]*\.(?:py|md|txt|xml|json|php|js|css|env|html?|ico|map|ya?ml|sql|db|log|zip|gz|svg|png|jpe?g|webp|aspx?|jsp|bak)$)[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/.*)?$/i;

export default {
    fetch(request, env) {
        const url = new URL(request.url);
        if (url.hostname === 'latentsearch.net') {
            url.host = 'www.latentsearch.net';
            url.protocol = 'https:';
            return Response.redirect(url, 307);
        }
        // Fetch the underlying HTML asset without redirecting Google's verification URL.
        if (url.pathname === '/googlee214b0468903b59d.html') {
            url.pathname = '/googlee214b0468903b59d';
            return env.ASSETS.fetch(new Request(url, request));
        }
        if (sitePath.test(url.pathname)) {
            url.pathname = '/search';
            return env.ASSETS.fetch(new Request(url, request));
        }
        return env.ASSETS.fetch(request);
    },
};
