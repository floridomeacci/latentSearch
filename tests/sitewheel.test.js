// Run with: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const { buildSite, siteIcon, spin, contrast, WHEEL } = require('../js/sitewheel.js');

const page = {
    brand: 'Tin Toy Times', tagline: 'Wind them up', nav: ['Home', 'Robots', 'Trains', 'Contact'],
    hero: { headline: 'The little robots that took over the shelf', sub: 'A history.' },
    sections: [{ heading: 'One', body: 'First.\n\nSecond.', has_image: true }, { heading: 'Two', body: 'Third.', quote: 'Tick.' }],
    footer: 'Made of tin',
};

test('the same address always gets the same design, other sites differ', () => {
    assert.equal(buildSite('https://a.com/x', page).html, buildSite('https://a.com/x', page).html);
    const looks = new Set();
    for (let i = 0; i < 500; i++) {
        const d = buildSite(`https://a${i}.com/`, page).design;
        looks.add([d.nav, d.hero, d.headline, d.flow, d.heading[0], d.colors.primary].join());
    }
    assert.equal(looks.size, 500);
});

test('every option can come up', () => {
    const seen = Object.fromEntries(Object.keys(WHEEL).map(k => [k, new Set()]));
    for (let s = 0; s < 4000; s++) { const d = spin(s * 7919); for (const k in seen) seen[k].add(d[k]); }
    for (const [k, options] of Object.entries(WHEEL)) {
        assert.equal(seen[k].size, new Set(options.map(o => Array.isArray(o) ? o[0] : o)).size, k);
    }
});

test('text is readable in every palette', () => {
    const pairs = ['ink bg', 'ink surface', 'ink surface2', 'muted bg', 'muted surface', 'primary bg', 'primary surface',
        'primaryFg primary', 'primaryFg end', 'accentFg accent', 'softFg soft'].map(p => p.split(' '));
    for (let s = 0; s < 20000; s++) {
        const d = spin(s * 7919);
        for (const p of [d.colors, ...d.blocks]) for (const [a, b] of pairs) {
            assert.ok(contrast(p[a], p[b]) >= 4.5, `seed ${s * 7919}: ${a} on ${b}`);
        }
    }
});

test('generated text cannot inject markup, and missing fields are fine', () => {
    const evil = '"></style><script>alert(1)</script>';
    const { html } = buildSite(evil, {
        brand: evil, tagline: evil, nav: [evil], hero: { headline: evil, sub: evil }, footer: evil,
        sections: [{ heading: evil, body: evil, quote: evil, has_image: true }],
    });
    assert.ok(!html.includes('<script>alert'));
    for (const c of [undefined, null, {}, { sections: 'x', nav: 'y' }]) assert.ok(buildSite('u', c).html.includes('</html>'));
});

test('site icon is stable, and the site name cannot inject markup', () => {
    for (let i = 0; i < 300; i++) {
        const icon = siteIcon(`https://site-${i}.com/`, '<b>');
        assert.equal(icon, siteIcon(`https://site-${i}.com/`, '<b>'));
        assert.ok(!icon.includes('<b>') && !icon.includes('><<'));
    }
});

test('pages of one site share their look, and links say where they go', () => {
    const look = url => { const { design: d } = buildSite(url, { nav: ['Home', 'A "b"', 'C'], current: 'C' }); return [d.colors, d.heading, d.body, d.nav, d.mark, d.footer]; };
    const heroes = new Set();
    for (let i = 0; i < 40; i++) {
        assert.deepEqual(look(`https://one.com/page-${i}`), look('https://one.com/'));
        heroes.add(buildSite(`https://one.com/page-${i}`, {}).design.hero);
    }
    assert.ok(heroes.size > 3);
    const { html } = buildSite('https://one.com/', { nav: ['Home', 'A "b"', 'C'], current: 'C' });
    assert.ok(html.includes('data-to="A &#34;b&#34;"') && html.includes('data-to="C" aria-current="page"'));
});
