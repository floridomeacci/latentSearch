const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const base = 'https://www.latentsearch.net/';

test('sitemap lists only canonical public pages', () => {
    const urls = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
    assert.deepEqual(urls.sort(), ['', 'about', 'images', 'privacy'].map(path => base + path));
    for (const url of urls) {
        const html = read((url.slice(base.length) || 'index') + '.html');
        assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
        assert.ok(html.includes(`<meta property="og:url" content="${url}">`));
        assert.doesNotMatch(html, /noindex/i);
    }
    const data = JSON.parse(read('index.html').match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.equal(data['@type'], 'WebSite');
    assert.equal(data.url, base);
});

test('crawlers can read the noindex rule on results and generated sites', () => {
    const robots = read('robots.txt');
    assert.ok(robots.includes('Sitemap: ' + base + 'sitemap.xml'));
    assert.doesNotMatch(robots, /^Disallow:\s*\//im);
    assert.match(read('search.html'), /<meta name="robots" content="noindex">/);
});

test('share cards and favicons are available on every public page', () => {
    const png = readFileSync(join(__dirname, '..', 'og-image.png'));
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
    for (const page of ['index', 'images', 'about', 'privacy', 'search']) {
        const html = read(page + '.html');
        const image = html.match(/property="og:image" content="([^"]+)"/)[1];
        assert.equal(new URL(image).origin + new URL(image).pathname, base + 'og-image.png');
        assert.ok(html.includes(`name="twitter:image" content="${image}"`));
        assert.match(html, /property="og:image:alt" content="[^"]+"/);
        const icons = [...html.matchAll(/rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)];
        assert.ok(icons.length >= 3);
        for (const [, href] of icons) {
            assert.ok(readFileSync(join(__dirname, '..', new URL(href, base).pathname)).length);
        }
    }
});
