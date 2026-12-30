const test = require('node:test');
const assert = require('node:assert/strict');

async function route(path, host = 'www.latentsearch.net') {
    const { default: worker } = await import('../cloudflare/worker.mjs');
    return worker.fetch(new Request('https://' + host + path), {
        ASSETS: { fetch: request => new Response(null, { headers: { 'x-asset': request.url } }) },
    });
}

test('the apex redirects to www with the original path and query', async () => {
    const response = await route('/search?q=moon&tbm=isch', 'latentsearch.net');
    assert.equal(response.status, 307);
    assert.equal(response.headers.get('location'), 'https://www.latentsearch.net/search?q=moon&tbm=isch');
});

test('generated addresses use the search shell without redirecting the visitor', async () => {
    for (const path of ['/tin-toys.com', '/tin-toys.com/history', '/www.tin-toys.com/about/team']) {
        const url = new URL((await route(path + '?page=2')).headers.get('x-asset'));
        assert.equal(url.pathname, '/search');
        assert.equal(url.search, '?page=2');
    }
});

test('ordinary pages, assets and missing files use static asset handling', async () => {
    for (const path of ['/', '/search', '/images', '/privacy', '/js/search.js', '/favicon.svg', '/server.py', '/.env', '/missing.js']) {
        assert.equal(new URL((await route(path)).headers.get('x-asset')).pathname, path);
    }
});

test('every page is sent with the same security headers as on Vercel', async () => {
    const { headers } = require('../vercel.json').headers[0];
    for (const path of ['/', '/tin-toys.com/history', '/googlee214b0468903b59d.html']) {
        const response = await route(path);
        for (const { key, value } of headers) assert.equal(response.headers.get(key), value, path + ' ' + key);
    }
});

test('plain http goes to https with the same path and query', async () => {
    const { default: worker } = await import('../cloudflare/worker.mjs');
    const response = await worker.fetch(new Request('http://www.latentsearch.net/tin-toys.com/history?page=2'), {});
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), 'https://www.latentsearch.net/tin-toys.com/history?page=2');
    assert.match((await route('/')).headers.get('strict-transport-security'), /max-age=\d+/);
});
