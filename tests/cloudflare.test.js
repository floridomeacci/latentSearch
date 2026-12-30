const test = require('node:test');
const assert = require('node:assert/strict');

async function route(path, host = 'www.latentsearch.net') {
    const { default: worker } = await import('../cloudflare/worker.mjs');
    return worker.fetch(new Request('https://' + host + path), {
        ASSETS: { fetch: request => new URL(request.url) },
    });
}

test('the apex redirects to www with the original path and query', async () => {
    const response = await route('/search?q=moon&tbm=isch', 'latentsearch.net');
    assert.equal(response.status, 307);
    assert.equal(response.headers.get('location'), 'https://www.latentsearch.net/search?q=moon&tbm=isch');
});

test('generated addresses use the search shell without redirecting the visitor', async () => {
    for (const path of ['/tin-toys.com', '/tin-toys.com/history', '/www.tin-toys.com/about/team']) {
        const url = await route(path + '?page=2');
        assert.equal(url.pathname, '/search');
        assert.equal(url.search, '?page=2');
    }
});

test('ordinary pages, assets and missing files use static asset handling', async () => {
    for (const path of ['/', '/search', '/images', '/privacy', '/js/search.js', '/favicon.svg', '/server.py', '/.env', '/missing.js']) {
        assert.equal((await route(path)).pathname, path);
    }
});
