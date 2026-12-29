/* ==========================================
   LatentSearch — Site wheel
   ==========================================
   Designs a fake website from its address. Every decision (colour, type,
   navigation, headline, section layouts, buttons…) is spun separately, so
   designs multiply instead of repeating. The address is the seed: the same
   page always looks the same. Technique from the design.wheel project.
   ========================================== */

(function (root) {
    // ── Randomness ──────────────────────────────────────────────────────────
    function hash(str) {
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
        return h >>> 0;
    }
    function createRng(seed) {
        let a = seed >>> 0;
        const next = () => {
            a = (a + 0x6d2b79f5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        return {
            int: (min, max) => min + Math.floor(next() * (max - min + 1)),
            pick: arr => arr[Math.floor(next() * arr.length)],
            bool: (p = 0.5) => next() < p,
            weighted: entries => {
                let r = next() * entries.reduce((s, e) => s + e[1], 0);
                for (const [v, w] of entries) if ((r -= w) < 0) return v;
                return entries[0][0];
            },
        };
    }

    // ── Colour: generated, then repaired until readable ─────────────────────
    function hsl(h, s, l) {
        h = ((h % 360) + 360) % 360; s /= 100; l = Math.max(0, Math.min(100, l)) / 100;
        const a = s * Math.min(l, 1 - l);
        const f = n => {
            const k = (n + h / 30) % 12;
            return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
        };
        return '#' + f(0) + f(8) + f(4);
    }
    const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const toHex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const mix = (a, b, t) => { const x = channels(a), y = channels(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
    function luminance(hex) {
        const [r, g, b] = channels(hex).map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    function contrast(a, b) {
        const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
        return (hi + 0.05) / (lo + 0.05);
    }
    const inkOn = bg => contrast(bg, '#ffffff') >= contrast(bg, '#0f1115') ? '#ffffff' : '#0f1115';
    function readable(color, backgrounds) {
        const worst = ink => Math.min(...backgrounds.map(bg => contrast(ink, bg)));
        const target = worst('#000000') >= worst('#ffffff') ? '#000000' : '#ffffff';
        for (let step = 0; step <= 25; step++) {
            const c = mix(color, target, step / 25);
            if (backgrounds.every(bg => contrast(c, bg) >= 4.6)) return c;
        }
        return target;
    }

    const SCHEMES = { mono: [0, 0], analogous: [32, -32], complementary: [180, 150], split: [150, 210], triadic: [120, 240] };

    /** All colours for one background. Used for the page and again for every tinted section. */
    function palette(bg, hue, accentHue, sat, tint, dark) {
        // Panels move away from the page colour, but never so far that no ink suits all three
        let surface, surface2, all;
        for (let k = 1; k >= 0; k -= 0.1) {
            surface = dark ? mix(bg, hsl(hue, tint, 60), 0.13 * k) : mix(bg, '#ffffff', 0.62 * k);
            surface2 = dark ? mix(bg, hsl(hue, tint, 60), 0.24 * k) : mix(bg, hsl(hue, tint, 40), 0.11 * k);
            all = [bg, surface, surface2];
            if (['#000000', '#ffffff'].some(ink => all.every(b => contrast(ink, b) >= 4.6))) break;
        }
        const primary = readable(hsl(hue, sat, dark ? 70 : 38), all);
        const accent = readable(hsl(accentHue, sat, dark ? 72 : 40), all);
        const ink = readable(hsl(hue, 14, dark ? 96 : 9), all);
        // The far end of a gradient is pulled back until text is readable all the way along it
        const primaryFg = inkOn(primary);
        let end = accent;
        for (let i = 0; i < 24 && ![0.25, 0.5, 0.75, 1].every(t => contrast(mix(primary, end, t), primaryFg) >= 4.5); i++) end = mix(end, primary, 0.15);
        return {
            bg, surface, surface2, ink, primary, primaryFg, accent, end,
            accentFg: inkOn(accent),
            muted: readable(mix(ink, bg, 0.32), all),
            line: mix(bg, ink, dark ? 0.24 : 0.17),
            soft: mix(surface, primary, 0.12),
            softFg: readable(primary, [mix(surface, primary, 0.12)]),
        };
    }

    // ── Type: heading, body and accent faces are chosen independently ───────
    // [name, fallback, weights, width factor for fitting long words]
    const HEADINGS = [
        ['Playfair Display', 'serif', '500;700;900', .58], ['DM Serif Display', 'serif', '400', .58], ['Fraunces', 'serif', '400;700;900', .62],
        ['Bodoni Moda', 'serif', '400;700', .6], ['Cormorant Garamond', 'serif', '400;600', .5], ['Libre Baskerville', 'serif', '400;700', .66],
        ['Instrument Serif', 'serif', '400', .48], ['Abril Fatface', 'serif', '400', .6], ['Gloock', 'serif', '400', .58], ['Vollkorn', 'serif', '400;700', .56],
        ['Space Grotesk', 'sans-serif', '400;700', .62], ['Syne', 'sans-serif', '500;800', .78], ['Sora', 'sans-serif', '400;700', .68],
        ['Bricolage Grotesque', 'sans-serif', '400;800', .6], ['Outfit', 'sans-serif', '300;700', .6], ['Urbanist', 'sans-serif', '400;800', .58],
        ['Epilogue', 'sans-serif', '400;800', .64], ['Lexend', 'sans-serif', '300;700', .66], ['Archivo Black', 'sans-serif', '400', .72],
        ['Anton', 'sans-serif', '400', .5], ['Bebas Neue', 'sans-serif', '400', .46], ['Barlow Condensed', 'sans-serif', '500;800', .48],
        ['Oswald', 'sans-serif', '400;700', .52], ['Alfa Slab One', 'serif', '400', .76], ['Righteous', 'sans-serif', '400', .64],
        ['Unbounded', 'sans-serif', '400;800', .86], ['Dela Gothic One', 'sans-serif', '400', .8], ['Space Mono', 'monospace', '400;700', .64],
        ['IBM Plex Mono', 'monospace', '400;700', .62], ['Chakra Petch', 'sans-serif', '400;700', .6], ['Rubik Mono One', 'sans-serif', '400', .9],
        ['Caprasimo', 'serif', '400', .64], ['Bowlby One', 'sans-serif', '400', .8], ['Pixelify Sans', 'sans-serif', '400;700', .6], ['Yeseva One', 'serif', '400', .62],
    ];
    const BODIES = [
        ['Inter', 'sans-serif'], ['DM Sans', 'sans-serif'], ['Source Sans 3', 'sans-serif'], ['Work Sans', 'sans-serif'], ['Public Sans', 'sans-serif'],
        ['Karla', 'sans-serif'], ['Mulish', 'sans-serif'], ['Manrope', 'sans-serif'], ['Figtree', 'sans-serif'], ['IBM Plex Sans', 'sans-serif'],
        ['Space Grotesk', 'sans-serif'], ['Rubik', 'sans-serif'], ['Literata', 'serif'], ['Source Serif 4', 'serif'], ['Lora', 'serif'],
        ['Crimson Pro', 'serif'], ['IBM Plex Serif', 'serif'], ['Newsreader', 'serif'], ['IBM Plex Mono', 'monospace'],
    ];
    const ACCENTS = [
        ['Instrument Serif', 'serif'], ['Caveat', 'cursive'], ['Space Mono', 'monospace'], ['Playfair Display', 'serif'], ['Syne', 'sans-serif'],
        ['Cormorant Garamond', 'serif'], ['DM Mono', 'monospace'], ['Permanent Marker', 'cursive'], ['Bricolage Grotesque', 'sans-serif'],
    ];

    // ── The wheel: independent choices ──────────────────────────────────────
    const WHEEL = {
        nav: ['classic', 'centered', 'split', 'masthead', 'index', 'menu', 'reverse', 'rail', 'capsule', 'boxed', 'band'],
        hero: [['center', 12], ['left', 14], ['split', 14], ['flip', 10], ['editorial', 14], ['fullbleed', 12], ['poster', 12], ['type', 9], ['overlap', 12]],
        headline: ['solid', 'poster', 'serif-accent', 'collage', 'extruded', 'outline', 'cutout', 'offset', 'two-tone', 'monument', 'marker', 'gradient'],
        flow: [['stack', 62], ['bento', 14], ['rows', 12], ['contents', 12]],
        strip: [['none', 45], ['index', 30], ['ticker', 25]],
        closing: ['panel', 'band', 'plain', 'split'],
        footer: ['compact', 'columns', 'wordmark', 'centered'],
        blocking: [['none', 45], ['zebra', 25], ['rainbow', 30]],
        texture: [['none', 46], ['dots', 12], ['grid', 9], ['lines', 8], ['mesh', 14], ['halo', 11]],
        radius: [0, 0, 4, 12, 22, 34],
        shadow: ['none', 'none', 'soft', 'hard', 'glow'],
        border: [[1, 60], [2, 25], [3, 15]],
        density: [.75, 1, 1, 1.4],
        gradient: ['linear', 'radial', 'conic', 'duotone', 'ribbon', 'spotlight'],
        button: ['solid', 'outline', 'soft', 'gradient', 'ink', 'raised', 'double', 'link', 'gloss'],
        buttonShape: ['theme', 'square', 'pill', 'cut', 'tab'],
        buttonIcon: [['', 35], ['→', 18], ['↗', 18], ['›', 10], ['+', 10], ['✦', 9]],
        lettering: ['normal', 'normal', 'upper', 'mono'],
        tag: ['solid', 'outline', 'soft'],
        tagShape: ['pill', 'square', 'ticket', 'bracket', 'flag', 'status', 'stamp'],
        mark: ['none', 'monogram', 'orbit', 'petals', 'grid', 'ribbon', 'spark', 'loops', 'steps'],
        picture: [['plain', 28], ['framed', 13], ['tilted', 11], ['arch', 12], ['duotone', 11], ['offset', 14], ['corner', 11]],
    };
    const SECTION_LAYOUTS = ['prose', 'aside', 'columns', 'card', 'lead', 'steps', 'number'];

    const PER_PAGE = ['hero', 'flow', 'strip', 'closing']; // the rest is the same on every page of a site
    const siteSeed = url => hash(String(url).replace(/^https?:\/\/(www\.)?/, '').split('/')[0].toLowerCase());

    function spin(seed, pageSeed = seed) {
        const rng = createRng(seed);
        const d = { seed };
        for (const [key, options] of Object.entries(WHEEL)) {
            // Its own generator per key: adding an option here never reshuffles the other choices
            const r = createRng(hash(key + (PER_PAGE.includes(key) ? pageSeed : seed)));
            d[key] = Array.isArray(options[0]) ? r.weighted(options) : r.pick(options);
        }
        d.dark = rng.bool(0.42);
        const hue = rng.int(0, 359), sat = rng.int(38, 100), tint = rng.int(4, 62);
        const [second, third] = SCHEMES[rng.pick(Object.keys(SCHEMES))];
        const page = d.dark ? hsl(hue, tint * 0.7, rng.int(5, 11)) : hsl(hue, tint, rng.int(90, 97));
        d.colors = palette(page, hue, hue + second, sat, tint, d.dark);
        // Section backgrounds: soft tints, or now and then one loud block
        d.blocks = [hue, hue + second, hue + third].map((h, i) => {
            const loud = d.blocking === 'rainbow' && i === seed % 3;
            const dark = loud ? !d.dark : d.dark;
            const bg = loud ? hsl(h, Math.max(sat, 45), dark ? 20 : 80) : hsl(h, d.dark ? 26 : 45, d.dark ? 17 : 90);
            return palette(bg, h, h + (second || 40), sat, tint, dark);
        });
        d.heading = rng.pick(HEADINGS);
        d.body = rng.pick(BODIES);
        d.accentFont = rng.pick(ACCENTS.filter(f => f[0] !== d.heading[0]));
        d.rng = createRng(pageSeed);
        return d;
    }

    // ── Pieces ──────────────────────────────────────────────────────────────
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
    const paragraphs = body => String(body || '').split(/\n\s*\n|\n/).map(p => p.trim()).filter(Boolean);
    const paras = list => list.map(p => `<p>${esc(p)}</p>`).join('');
    const num = i => String(i + 1).padStart(2, '0');

    const MARKS = {
        orbit: '<g fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="16" cy="16" rx="14" ry="6" transform="rotate(-35 16 16)"/><ellipse cx="16" cy="16" rx="14" ry="6" transform="rotate(35 16 16)"/></g><circle cx="16" cy="16" r="3"/>',
        petals: [0, 90, 180, 270].map(a => `<ellipse cx="16" cy="9" rx="5" ry="7" transform="rotate(${a} 16 16)"/>`).join(''),
        grid: '<rect x="3" y="3" width="11" height="11" rx="1"/><rect x="18" y="3" width="11" height="11" rx="5.5"/><rect x="3" y="18" width="11" height="11" rx="1"/><rect x="19" y="19" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2"/>',
        ribbon: '<path d="M4 25V7l12 18V7l12 18V7" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/>',
        spark: '<path d="m16 1 3 10 10-6-6 10 8 2-10 3 6 10-10-6-3 8-2-11-10 6 6-10-8-2 11-3-6-10 10 6Z"/>',
        loops: '<g fill="none" stroke="currentColor" stroke-width="3"><rect x="3" y="7" width="17" height="18" rx="8.5"/><rect x="12" y="7" width="17" height="18" rx="8.5"/></g>',
        steps: '<path d="M3 29V22h7v-7h7V8h7V3h5v26Z"/>',
    };

    const colorVars = p => Object.entries({
        bg: p.bg, surface: p.surface, surface2: p.surface2, ink: p.ink, muted: p.muted, line: p.line, primary: p.primary,
        primaryFg: p.primaryFg, accent: p.accent, accentFg: p.accentFg, soft: p.soft, softFg: p.softFg, end: p.end,
    }).map(([k, v]) => `--${k}:${v}`).join(';');

    function gradientCss(style) {
        const a = 'var(--primary)', b = 'var(--end)';
        return {
            linear: `linear-gradient(135deg,${a},${b})`,
            radial: `radial-gradient(120% 120% at 25% 20%,${a},${b})`,
            conic: `conic-gradient(from 210deg,${a},${b},${a})`,
            duotone: `linear-gradient(180deg,${a} 0 50%,${b} 50%)`,
            ribbon: `linear-gradient(120deg,${a},${b} 28%,${a} 52%,${b} 78%,${a})`,
            spotlight: `radial-gradient(ellipse at 50% 0%,${b},${a} 72%)`,
        }[style];
    }

    /** Split a headline into opening, middle and closing words so each can be styled. */
    function headlineParts(text) {
        const words = String(text).split(/\s+/).filter(Boolean);
        if (words.length < 3) return [words.join(' '), '', ''];
        const a = Math.ceil(words.length / 3), b = Math.ceil((words.length - a) / 2);
        return [words.slice(0, a), words.slice(a, a + b), words.slice(a + b)].map(w => w.join(' '));
    }

    // ── Page ────────────────────────────────────────────────────────────────
    /** A small tile with the logo and colours a site will have when it is opened. */
    function siteIcon(url, name) {
        const { mark, colors } = spin(siteSeed(url));
        const inner = MARKS[mark] || `<text x="16" y="23" text-anchor="middle" font-size="20" font-weight="700">${esc(String(name || '?').trim()[0])}</text>`;
        return `<svg class="site-icon" viewBox="-8 -8 48 48" aria-hidden="true" style="background:${colors.primary};color:${colors.primaryFg}" fill="currentColor">${inner}</svg>`;
    }

    function buildSite(url, content) {
        const c = content || {};
        const d = spin(siteSeed(url), hash(String(url)));
        const brand = String(c.brand || 'Site');
        const nav = (Array.isArray(c.nav) ? c.nav : []).slice(0, 5).map(String);
        while (nav.length < 3) nav.push(['Home', 'About', 'Contact'][nav.length]);
        const hero = c.hero || {};
        const headline = String(hero.headline || brand);
        const sections = (Array.isArray(c.sections) ? c.sections : []).map(s => ({ ...s, text: paragraphs(s.body) }));
        const tagline = String(c.tagline || hero.sub || '');
        const footnote = String(c.footer || '') || `© ${new Date().getFullYear()} ${brand}`;

        // Pictures: a few per page. Each has its own artwork underneath, so an empty one still looks designed.
        let pictures = 0;
        const picture = (label, extra = '') => {
            const i = pictures++;
            return `<figure class="pic ${extra}"><div class="pic-in art-${(d.seed + i) % 4}"><img alt="" hidden data-latent-img="${esc(label)}" data-latent-idx="${i}"></div></figure>`;
        };

        const mark = d.mark === 'none' ? '' : `<span class="mark" aria-hidden="true">${d.mark === 'monogram'
            ? `<b>${esc(brand.split(/\s+/).map(w => w[0]).slice(0, 2).join(''))}</b>`
            : `<svg viewBox="0 0 32 32" fill="currentColor">${MARKS[d.mark]}</svg>`}</span>`;
        const logo = `<a href="#" data-to="" class="logo">${mark}<span>${esc(brand)}</span></a>`;
        const button = (label, kind = d.button) => `<a href="#" data-to="${esc(label)}" class="btn btn-${kind} shape-${d.buttonShape} let-${d.lettering}">${esc(label)}${d.buttonIcon ? `<i aria-hidden="true">${d.buttonIcon}</i>` : ''}</a>`;
        const tag = label => `<span class="tag tag-${d.tag} tagshape-${d.tagShape}">${esc(label)}</span>`;
        const links = (items, numbered) => `<nav class="links">${items.map((n, i) => `<a href="#" data-to="${esc(n)}"${n === c.current ? ' aria-current="page"' : ''}>${numbered ? `<small>${num(i)}</small>` : ''}${esc(n)}</a>`).join('')}</nav>`;
        const cta = nav[nav.length - 1], rest = nav.slice(0, -1);

        const header = {
            classic: () => logo + links(rest) + button(cta),
            centered: () => links(rest) + logo + button(cta),
            split: () => links(nav.slice(0, Math.ceil(nav.length / 2))) + logo + links(nav.slice(Math.ceil(nav.length / 2))),
            masthead: () => `<div class="meta"><span>${esc(tagline)}</span></div>${logo}${links(nav)}`,
            index: () => logo + `<span class="meta">${esc(tagline)}</span>` + links(nav, true),
            menu: () => `<details class="menu"><summary><i></i>${esc(nav[0])}</summary>${links(nav, true)}</details>${logo}${button(cta)}`,
            reverse: () => button(cta) + links(rest) + logo,
            rail: () => logo + links(nav, true) + `<span class="meta">${esc(tagline)}</span>`,
            capsule: () => `<div class="capsule">${logo}${links(rest)}${button(cta)}</div>`,
            boxed: () => logo + links(nav),
            band: () => `<div class="bandtop">${logo}${button(cta)}</div>${links(rest)}`,
        }[d.nav]();

        const [h1, h2, h3] = headlineParts(headline);
        const longest = Math.max(...headline.split(/\s+/).map(w => w.length), 4);
        const caps = ['poster', 'monument'].includes(d.headline) ? 1.14 : 1;
        const base = d.headline === 'monument' ? 15 : { type: 12, left: 11, editorial: 10.5, poster: 11, fullbleed: 10, center: 9 }[d.hero] || 13;
        const size = Math.min(base * Math.min(1, 7 / Math.sqrt(headline.length)), 92 / (longest * d.heading[3] * caps)).toFixed(2);
        const title = `<h1 class="title head-${d.headline}" style="--size:${size}cqi"><span class="h-a">${esc(h1)} </span><span class="h-b">${esc(h2)} </span><span class="h-c">${esc(h3)}</span></h1>`;
        const showsPicture = d.hero !== 'type';
        const heroHtml = `<section class="hero hero-${d.hero}">` +
            `<div class="hero-title">${d.rng.bool(0.7) ? tag(nav[1]) : ''}${title}</div>` +
            `<div class="hero-copy"><p>${esc(hero.sub)}</p><div class="actions">${button(nav[2])}${d.rng.bool(0.5) ? button(nav[0], d.button === 'link' ? 'outline' : 'link') : ''}</div></div>` +
            (showsPicture ? picture(headline, 'hero-pic') : '') + '</section>';

        const names = sections.map(s => s.heading).filter(Boolean);
        const strip = d.strip === 'none' || names.length < 2 ? '' : d.strip === 'index'
            ? `<div class="strip">${names.map((n, i) => `<span><small>${num(i)}</small>${esc(n)}</span>`).join('')}</div>`
            : `<div class="ticker"><div>${[0, 1].map(k => `<span${k ? ' aria-hidden="true"' : ''}>${[...names, tagline].map(n => `${esc(n)} <i>✦</i> `).join('')}</span>`).join('')}</div></div>`;

        const quoteStyle = d.rng.pick(['big', 'rule', 'card', 'center']);
        let lastLayout = '';
        const sectionHtml = sections.map((s, i) => {
            const layout = d.rng.pick(SECTION_LAYOUTS.filter(l => l !== lastLayout && !(l === 'steps' && s.text.length < 2)));
            lastLayout = layout;
            const block = d.blocking === 'none' ? null : d.blocking === 'zebra' ? (i % 2 ? d.blocks[0] : null) : d.blocks[i % 3];
            const withPicture = d.flow !== 'rows' && pictures < 3 && (s.has_image || d.rng.bool(0.35));
            const heading = `<header class="sec-head">${layout === 'number' || d.flow === 'rows' ? `<span class="bignum">${num(i)}</span>` : d.rng.bool(0.4) ? tag(nav[i % nav.length]) : ''}<h2>${esc(s.heading)}</h2></header>`;
            const text = layout === 'steps'
                ? `<ol class="text">${s.text.map((p, k) => `<li><b>${num(k)}</b><p>${esc(p)}</p></li>`).join('')}</ol>`
                : `<div class="text">${paras(s.text)}</div>`;
            const quote = s.quote ? `<blockquote class="quote q-${quoteStyle}">${esc(s.quote)}</blockquote>` : '';
            return `<section id="s${i}" class="sec sec-${layout}${block ? ' tinted' : ''}${withPicture ? ` has-pic side-${d.rng.bool() ? 'a' : 'b'}` : ''}"${block ? ` style="${colorVars(block)}"` : ''}><div class="sec-in">${heading}${withPicture ? picture(s.heading) : ''}${text}${quote}</div></section>`;
        }).join('');
        const contents = d.flow === 'contents' ? `<aside class="toc"><b>${esc(nav[0])}</b>${names.map((n, i) => `<a href="#" data-section="s${i}">${num(i)} ${esc(n)}</a>`).join('')}</aside>` : '';

        const closing = `<section class="close close-${d.closing}"><div><h2>${esc(tagline || headline)}</h2>${button(cta, d.closing === 'band' || d.closing === 'panel' ? 'invert' : d.button)}</div></section>`;
        const foot = `<footer class="foot foot-${d.footer}">${d.footer === 'wordmark' ? `<div class="wordmark" style="--size:${Math.min(24, 96 / (brand.length * d.heading[3])).toFixed(2)}cqi">${esc(brand)}</div>` : logo}${d.footer === 'compact' ? '' : links(nav)}<small>${esc(footnote)}</small></footer>`;

        const families = new Map();
        [[d.heading[0], d.heading[2]], [d.body[0], '400;600'], [d.accentFont[0], '400']].forEach(([name, weights]) =>
            families.set(name, [...new Set([...(families.get(name) || []), ...weights.split(';')])].sort((a, b) => a - b)));
        const fonts = 'https://fonts.googleapis.com/css2?' + [...families].map(([n, w]) => `family=${n.replace(/ /g, '+')}:wght@${w.join(';')}`).join('&') + '&display=swap';
        const weights = d.heading[2].split(';');

        const shadow = { none: 'none', soft: `0 14px 40px ${d.colors.ink}1c`, hard: `6px 6px 0 ${d.colors.ink}`, glow: `0 12px 48px ${d.colors.primary}55` }[d.shadow];
        const texture = {
            none: 'none',
            dots: `radial-gradient(${d.colors.ink}1c 1px,transparent 1.4px)`,
            grid: `linear-gradient(${d.colors.ink}12 1px,transparent 1px),linear-gradient(90deg,${d.colors.ink}12 1px,transparent 1px)`,
            lines: `repeating-linear-gradient(0deg,${d.colors.ink}10 0 1px,transparent 1px 9px)`,
            mesh: `radial-gradient(50vw 40vw at 8% 0%,${d.colors.primary}1f,transparent 70%),radial-gradient(45vw 40vw at 95% 25%,${d.colors.accent}1c,transparent 70%)`,
            halo: `radial-gradient(38vw 38vw at 80% 10%,${d.colors.accent}1f,transparent 70%)`,
        }[d.texture];
        const vars = `${colorVars(d.colors)};--r:${d.radius}px;--b:${d.border}px;--gap:${d.density};--shadow:${shadow};--grad:${gradientCss(d.gradient)};` +
            `--texture:${texture};--tsize:${{ dots: '18px 18px', grid: '32px 32px' }[d.texture] || 'auto'};` +
            `--fh:'${d.heading[0]}',${d.heading[1]};--fb:'${d.body[0]}',${d.body[1]};--fa:'${d.accentFont[0]}',${d.accentFont[1]};--wh:${weights[weights.length - 1]};--wl:${weights[0]}`;

        const html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
            '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
            `<link href="${fonts.replace(/&/g, '&amp;')}" rel="stylesheet"><style>:root{${vars}}${CSS}</style></head>` +
            `<body class="nav-is-${d.nav} pic-is-${d.picture}"><header class="top nav-${d.nav}">${header}</header>` +
            `<main>${heroHtml}${strip}<div class="flow flow-${d.flow}">${contents}<div class="secs">${sectionHtml}</div></div>${closing}${foot}</main>` +
            `<script>${SCRIPT}</` + 'script></body></html>';
        return { html, design: d };
    }

    // Runs inside the sandboxed page: links are reported to the viewer, pictures arrive by message
    const SCRIPT = 'document.addEventListener("click",function(e){var a=e.target.closest("a");if(!a)return;e.preventDefault();' +
        'if(a.dataset.section)document.getElementById(a.dataset.section).scrollIntoView({behavior:"smooth"});' +
        'else if("to" in a.dataset)parent.postMessage({type:"latent-open",to:a.dataset.to,tab:e.metaKey||e.ctrlKey},"*")},true);' +
        'addEventListener("message",function(e){if(e.source===parent&&e.data&&e.data.type==="latent-top")scrollTo({top:0,behavior:"smooth"})});' +
        'document.addEventListener("keydown",function(e){if(e.key==="Escape")parent.postMessage({type:"latent-close"},"*")});' +
        'addEventListener("message",function(e){if(!e.data||e.data.type!=="latent-img")return;' +
        'var i=document.querySelector(\'img[data-latent-idx="\'+Number(e.data.idx)+\'"]\');if(!i)return;' +
        'i.onload=function(){i.hidden=false};i.src=e.data.url});';

    const CSS = `
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
html{-webkit-text-size-adjust:100%}
body{background:var(--bg);color:var(--ink);font:400 17px/1.7 var(--fb);background-image:var(--texture);background-size:var(--tsize);min-height:100vh;overflow-x:hidden;--g:clamp(20px,5vw,76px);--v:calc(clamp(44px,7vw,104px)*var(--gap))}
a{color:inherit;text-decoration:none}h1,h2{font-family:var(--fh);font-weight:var(--wh);line-height:1.08;letter-spacing:-.02em;overflow-wrap:break-word;text-wrap:balance}
p+p{margin-top:1em}main{min-width:0}small{font-size:.76rem}
a:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.logo{display:inline-flex;align-items:center;gap:.5em;font:var(--wh) 1.3rem/1.1 var(--fh);letter-spacing:-.01em}
.mark{display:inline-grid;place-items:center;width:1.5em;height:1.5em;color:var(--primary);flex:none}.mark svg{width:100%}.mark b{display:grid;place-items:center;width:100%;height:100%;background:var(--primary);color:var(--primaryFg);font-size:.62em;border-radius:min(var(--r),10px)}
.links{display:flex;flex-wrap:wrap;gap:.4em 1.7em;font-size:.92rem}.links a{padding:.35em 0;border-bottom:2px solid transparent}.links a:hover{border-color:var(--accent)}.links small{color:var(--muted);margin-right:.5em}
.meta{color:var(--muted);font-size:.84rem;line-height:1.4}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.6em;padding:.72em 1.35em;font:600 .92rem/1.2 var(--fb);border:2px solid transparent;border-radius:min(var(--r),22px);transition:transform .15s}.btn:hover{transform:translateY(-2px)}.btn i{font-style:normal}
.btn-solid{background:var(--primary);color:var(--primaryFg)}.btn-outline{border-color:currentColor}.btn-soft{background:var(--soft);color:var(--softFg)}.btn-gradient{background:var(--grad);color:var(--primaryFg)}.btn-ink{background:var(--ink);color:var(--bg)}
.btn-raised{background:var(--accent);color:var(--accentFg);border-color:var(--ink);box-shadow:0 5px 0 var(--ink)}.btn-double{border:4px double currentColor}.btn-link{padding-inline:0;border-radius:0!important;border-width:0 0 2px;border-color:currentColor}
.btn-gloss{background:linear-gradient(#ffffff2e,#ffffff00 50%),var(--primary);color:var(--primaryFg);box-shadow:inset 0 1px 0 #ffffff55,0 4px 12px #0003}.btn-invert{background:var(--primaryFg);color:var(--primary)}
.shape-square{border-radius:0}.shape-pill{border-radius:99px}.shape-cut{border-radius:0 16px}.shape-tab{border-radius:12px 12px 2px 2px}
.let-upper{text-transform:uppercase;letter-spacing:.08em;font-size:.8rem}.let-mono{font-family:'Space Mono',monospace;text-transform:uppercase;font-size:.78rem}
.tag{display:inline-block;font:600 .78rem/1.3 var(--fb);padding:.4em .9em;margin-bottom:1.3em;border:1.5px solid transparent}
.tag-solid{background:var(--accent);color:var(--accentFg)}.tag-outline{border-color:currentColor}.tag-soft{background:var(--soft);color:var(--softFg)}
.tagshape-pill{border-radius:99px}.tagshape-ticket{border-radius:0 10px}.tagshape-flag{clip-path:polygon(0 0,100% 0,calc(100% - 9px) 50%,100% 100%,0 100%);padding-right:1.7em}.tagshape-stamp{border:4px double currentColor;transform:rotate(-2deg)}
.tagshape-bracket,.tagshape-status{background:none;color:var(--ink);border:0;padding-inline:0}.tagshape-bracket::before{content:"[ "}.tagshape-bracket::after{content:" ]"}.tagshape-status::before{content:"";display:inline-block;width:.6em;height:.6em;border-radius:50%;background:var(--accent);margin-right:.6em}

.top{display:flex;align-items:center;gap:1.2em 2.2em;flex-wrap:wrap;padding:1.2rem var(--g);border-bottom:var(--b) solid var(--line);position:relative;z-index:2}
.nav-classic .links,.nav-boxed .links,.nav-index .links{margin-left:auto}
.nav-centered,.nav-split{display:grid;grid-template-columns:1fr auto 1fr}.nav-centered .btn,.nav-split .links:last-child{justify-self:end}
.nav-masthead{flex-direction:column;text-align:center;padding-top:1.4rem;gap:.7rem}.nav-masthead .logo{font-size:clamp(2.2rem,7vw,5.2rem);max-width:100%;flex-direction:column;gap:.15em}.nav-masthead .mark{width:.8em;height:.8em}.nav-masthead .logo span{min-width:0;overflow-wrap:anywhere}.nav-masthead .links{justify-content:center;border-top:var(--b) solid var(--ink);width:100%;padding-top:.6rem}
.nav-index{align-items:start}.nav-index .meta{max-width:22ch}.nav-index .links{flex-direction:column;gap:0;font-size:.86rem}
.nav-menu{justify-content:space-between}.menu{position:relative}.menu summary{cursor:pointer;list-style:none;display:flex;align-items:center;gap:.7em}.menu summary::-webkit-details-marker{display:none}.menu summary i{width:22px;height:9px;border-block:2px solid}.menu .links{position:absolute;top:calc(100% + 12px);left:0;flex-direction:column;background:var(--surface);padding:1.2em 1.8em;border:var(--b) solid var(--line);border-radius:min(var(--r),18px);box-shadow:0 16px 40px #0003;min-width:230px;z-index:9}
.nav-reverse .logo{margin-left:auto}.nav-capsule{border:0;justify-content:center}.capsule{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:.6em 2em;background:var(--surface);border:var(--b) solid var(--line);border-radius:44px;padding:.6em 1.4em;box-shadow:var(--shadow)}
.nav-boxed{padding:0;gap:0;align-items:stretch}.nav-boxed .logo{padding:1.1rem var(--g)}.nav-boxed .links{gap:0}.nav-boxed .links a{padding:1.3rem 1.5rem;border:0;border-left:var(--b) solid var(--line)}.nav-boxed .links a:hover{background:var(--surface2)}
.nav-band{display:block;padding:0;border:0}.bandtop{display:flex;justify-content:space-between;align-items:center;gap:1em;padding:1.1rem var(--g)}.nav-band .links{background:var(--primary);color:var(--primaryFg);padding:.55rem var(--g)}

.pic{position:relative;min-width:0}.pic-in{position:relative;overflow:hidden;aspect-ratio:4/3;border-radius:var(--r);background:var(--grad)}.pic-in::before{content:"";position:absolute;inset:0;opacity:.5}
.art-0::before{background:radial-gradient(circle at 70% 65%,var(--primaryFg) 0 18%,transparent 18.5%),repeating-radial-gradient(circle at 70% 65%,transparent 0 24px,var(--primaryFg) 24px 25px)}.art-1::before{background:repeating-linear-gradient(45deg,transparent 0 22px,var(--primaryFg) 22px 24px)}.art-2::before{background:conic-gradient(from 90deg at 50% 50%,transparent 25%,var(--primaryFg) 0 50%,transparent 0 75%,var(--primaryFg) 0) 0 0/88px 88px;opacity:.18}.art-3::before{background:radial-gradient(circle at 0 100%,var(--primaryFg) 0 38%,transparent 38.4%),radial-gradient(circle at 100% 0,var(--primaryFg) 0 24%,transparent 24.4%);opacity:.3}
.pic img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.pic-is-framed .pic{padding:14px;border:var(--b) solid var(--ink);background:var(--surface);border-radius:var(--r)}.pic-is-framed .pic-in{border-radius:calc(var(--r)*.6)}
.pic-is-tilted .pic{transform:rotate(-2.2deg)}.pic-is-tilted .pic-in{box-shadow:var(--shadow)}.pic-is-arch .pic-in{border-radius:999px 999px 0 0;aspect-ratio:4/4.6}
.pic-is-duotone .pic img{filter:grayscale(1) contrast(1.15);mix-blend-mode:luminosity}.pic-is-offset .pic::before{content:"";position:absolute;inset:16px -16px -16px 16px;border-radius:var(--r);background:var(--accent)}.pic-is-corner .pic-in{border-radius:0 90px}

.hero{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:clamp(22px,3vw,44px);padding:var(--v) var(--g)}.hero>*{grid-column:1/-1;min-width:0}.hero-title{container-type:inline-size}
.hero-copy{max-width:36em}.hero-copy>p{font-size:clamp(1.05rem,1.5vw,1.3rem);line-height:1.55;color:var(--muted)}.actions{display:flex;flex-wrap:wrap;gap:.8em 1.4em;align-items:center;margin-top:1.7em}
.title{font-size:clamp(2.1rem,var(--size),10.5rem);line-height:1}
@media(min-width:860px){
.hero-split .hero-title,.hero-split .hero-copy{grid-column:1/7}.hero-split .hero-pic{grid-column:7/-1;grid-row:1/3;align-self:center}
.hero-flip .hero-title,.hero-flip .hero-copy{grid-column:6/-1}.hero-flip .hero-pic{grid-column:1/6;grid-row:1/3;align-self:center}
.hero-left .hero-copy{grid-column:1/6}.hero-left .hero-pic{grid-column:6/-1}.hero-editorial .hero-pic{grid-column:1/8;grid-row:2}.hero-editorial .hero-copy{grid-column:8/-1;grid-row:2;border-top:var(--b) solid var(--ink);padding-top:1.2em}
.hero-type .hero-copy{grid-column:7/-1}.hero-poster .hero-title{grid-column:1/-1}.hero-poster .hero-copy{grid-column:1/7;align-self:end}.hero-poster .hero-pic{grid-column:8/-1}
.hero-overlap .hero-pic{grid-column:4/-1;grid-row:1/3}.hero-overlap .hero-title{grid-column:1/8;grid-row:1;z-index:1;background:var(--bg);padding:clamp(20px,3vw,44px) clamp(20px,3vw,44px) 0 0;align-self:end;margin-top:9vw}.hero-overlap .hero-copy{grid-column:1/8;grid-row:2;z-index:1;background:var(--bg);padding:0 clamp(20px,3vw,44px) 20px 0;margin-top:calc(clamp(22px,3vw,44px)*-1);padding-top:clamp(22px,3vw,44px);max-width:none}
}
.hero-center{text-align:center}.hero-center .hero-copy{margin-inline:auto}.hero-center .actions{justify-content:center}.hero-center .hero-pic .pic-in,.hero-left .hero-pic .pic-in{aspect-ratio:16/8}.hero-center .hero-pic{max-width:1100px;width:100%;margin-inline:auto}
.hero-poster{background:var(--grad);color:var(--primaryFg);--ink:var(--primaryFg);--muted:var(--primaryFg);--accent:var(--primaryFg);--accentFg:var(--primary);--soft:var(--primaryFg);--softFg:var(--primary)}.hero-poster .btn:not(.btn-link):not(.btn-outline):not(.btn-double){background:var(--primaryFg);color:var(--primary)}.hero-poster .h-a,.hero-poster .h-b,.hero-poster .h-c{--primary:var(--primaryFg)}
.hero-fullbleed{position:relative;min-height:min(84vh,820px);align-content:end;isolation:isolate;color:#fff;--ink:#fff;--muted:#fff;--accent:#fff;--accentFg:#111;--soft:#fff;--softFg:#111;--bg:#111;--primary:#fff;--primaryFg:#111;--end:#ddd}.hero-fullbleed .hero-pic{position:absolute;inset:0;grid-area:auto;z-index:-1;padding:0!important;border:0!important;transform:none!important}.hero-fullbleed .pic-in{height:100%;aspect-ratio:auto!important;border-radius:0!important;background:#333}.hero-fullbleed .hero-pic::before{display:none}.hero-fullbleed .hero-pic::after{content:"";position:absolute;inset:0;background:linear-gradient(#0009,#000c)}

.head-solid{font-weight:var(--wl)}.head-poster,.head-monument{text-transform:uppercase;letter-spacing:-.035em;line-height:.94}.head-serif-accent .h-c{font-family:var(--fa);font-weight:400;color:var(--primary)}.head-collage .h-b{font-family:var(--fa);font-weight:400;font-size:.88em}.head-collage .h-c{color:var(--primary)}
.head-extruded{text-shadow:1px 1px 0 var(--soft),2px 2px 0 var(--soft),3px 3px 0 var(--soft),4px 4px 0 var(--soft),5px 5px 0 var(--soft)}.head-outline .h-b{color:var(--bg);-webkit-text-stroke:max(.05em,3px) var(--ink);paint-order:stroke fill}.hero-poster .head-outline .h-b{color:var(--primary)}
.head-cutout{line-height:1.2}.head-cutout .h-c{background:linear-gradient(var(--ink),var(--ink)) 50% 52%/100% 80% no-repeat;color:var(--bg);padding:0 .16em;-webkit-box-decoration-break:clone;box-decoration-break:clone}.hero-poster .head-cutout .h-c{color:var(--softFg)}
@media(min-width:700px){.head-offset span{display:block}.head-offset .h-b{padding-left:.9em}.head-offset .h-c{padding-left:.35em;color:var(--primary)}}
.head-two-tone .h-a,.head-two-tone .h-c{color:var(--primary)}.head-marker .h-b{background:linear-gradient(transparent 62%,var(--soft) 62% 92%,transparent 92%)}.hero-poster .head-marker .h-b,.hero-fullbleed .head-marker .h-b{background:none;text-decoration:underline;text-decoration-thickness:.07em}
.head-gradient .h-b,.head-gradient .h-c{background:linear-gradient(100deg,var(--primary),var(--end));-webkit-background-clip:text;background-clip:text;color:transparent}.hero-poster .head-gradient .h-b,.hero-poster .head-gradient .h-c{background:none;color:inherit}

.strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));border-block:var(--b) solid var(--line);margin-inline:var(--g)}.strip span{padding:1.2em 1.2em 1.2em 0;font:var(--wl) 1.05rem/1.3 var(--fh)}.strip small{display:block;font-family:var(--fb);color:var(--muted);margin-bottom:.4em}
.ticker{overflow:hidden;background:var(--accent);color:var(--accentFg);padding:.8em 0;font:var(--wh) 1.15rem/1.3 var(--fh);white-space:nowrap}.ticker>div{display:inline-flex;animation:tick 40s linear infinite}.ticker i{font-style:normal;margin:0 1em}@keyframes tick{to{transform:translateX(-50%)}}

.sec{color:var(--ink);padding:var(--v) var(--g)}.sec.tinted{background:var(--bg)}.sec-in{max-width:1200px;margin-inline:auto;display:grid;gap:1.6em clamp(28px,5vw,80px)}.sec-in>*{min-width:0}.sec h2{font-size:clamp(1.7rem,3.6vw,3.3rem)}.text{max-width:68ch}
.sec-prose .sec-in{max-width:760px}.sec-columns .text{max-width:none}.sec-columns .text p:first-child::first-letter{font:var(--wh) 3.6em/.82 var(--fh);float:left;margin:.06em .1em 0 0;color:var(--primary)}
.sec-card .sec-in{background:var(--surface);border:var(--b) solid var(--line);border-radius:var(--r);box-shadow:var(--shadow);padding:clamp(24px,4.5vw,64px)}.sec-lead .text p:first-child{font-size:clamp(1.2rem,2vw,1.6rem);line-height:1.45;font-family:var(--fh);font-weight:var(--wl)}
ol.text{list-style:none;max-width:none;display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr))}ol.text li{border-top:max(3px,var(--b)) solid var(--primary);background:var(--surface);padding:1.3em;border-radius:0 0 min(var(--r),20px) min(var(--r),20px)}ol.text b{color:var(--primary);font-family:var(--fh);font-size:1.4rem}
.bignum{display:block;font:var(--wh) clamp(3.4rem,9vw,8rem)/.9 var(--fh);color:var(--primary);margin-bottom:.12em}
@media(min-width:860px){.sec-columns .text{columns:2;column-gap:clamp(28px,4vw,64px)}.sec-aside .sec-in,.sec-number .sec-in{grid-template-columns:1fr 1.7fr}.sec-aside .text,.sec-aside .quote,.sec-aside .pic,.sec-number .text,.sec-number .quote,.sec-number .pic{grid-column:2}.sec-aside .sec-head,.sec-number .sec-head{grid-row:1/4}
.has-pic:is(.sec-prose,.sec-card,.sec-lead) .sec-in{grid-template-columns:1fr 1fr;max-width:1200px;align-items:center}.has-pic:is(.sec-prose,.sec-card,.sec-lead) .pic{grid-column:2;grid-row:1/3}.has-pic:is(.sec-prose,.sec-card,.sec-lead) .sec-head{align-self:end}.has-pic:is(.sec-prose,.sec-card,.sec-lead) .text{align-self:start}.has-pic:is(.sec-prose,.sec-card,.sec-lead) .quote{grid-column:1/-1}.has-pic.side-b:is(.sec-prose,.sec-card,.sec-lead) .pic{grid-column:1}.has-pic.side-b:is(.sec-prose,.sec-card,.sec-lead) :is(.sec-head,.text){grid-column:2}}
.sec-columns .pic-in,.sec-steps .pic-in{aspect-ratio:21/9}.pic-is-arch :is(.sec-columns,.sec-steps) .pic-in{border-radius:var(--r)}
.quote{font-family:var(--fh);font-weight:var(--wl);font-size:clamp(1.35rem,2.6vw,2.3rem);line-height:1.25}.q-big::before{content:"\\201C";display:block;font-size:3em;line-height:.7;height:.45em;color:var(--primary)}.q-rule{border-left:max(4px,var(--b)) solid var(--accent);padding-left:.9em}.q-card{background:var(--grad);color:var(--primaryFg);padding:1.2em;border-radius:var(--r)}.q-center{text-align:center;font-family:var(--fa);border-block:var(--b) solid var(--line);padding:1em 0}

.flow-bento{padding:var(--v) var(--g)}.flow-bento .secs{display:grid;gap:18px;grid-template-columns:repeat(6,1fr);max-width:1300px;margin-inline:auto}.flow-bento .sec{grid-column:1/-1;padding:clamp(22px,3vw,44px);background:var(--surface);border:var(--b) solid var(--line);border-radius:var(--r);box-shadow:var(--shadow)}.flow-bento .sec.tinted{background:var(--bg)}.flow-bento .sec-in{display:flex!important;flex-direction:column;background:none!important;border:0!important;box-shadow:none!important;padding:0!important}.flow-bento .sec-in>*{align-self:stretch!important}.flow-bento .sec-lead .text p:first-child{font-size:1.15rem}.flow-bento .text{columns:auto!important}.flow-bento .sec h2{font-size:clamp(1.5rem,2.4vw,2.3rem)}.flow-bento ol.text{grid-template-columns:1fr}
@media(min-width:860px){.flow-bento .sec{grid-column:span 3}.flow-bento .sec:first-child{grid-column:span 4}.flow-bento .sec:nth-child(2){grid-column:span 2}.flow-bento .sec:nth-child(3):last-child{grid-column:1/-1}.flow-bento .sec:only-child{grid-column:1/-1}
.flow-rows .sec-in{grid-template-columns:.4fr 1fr 1.5fr!important;align-items:start}.flow-rows .sec-head{display:contents}.flow-rows :is(.text,.quote){grid-column:3!important;columns:auto!important;grid-row:auto!important}.flow-rows ol.text{grid-template-columns:1fr}.flow-rows .bignum{font-size:clamp(2.4rem,5vw,4.4rem)}
.flow-contents{display:grid;grid-template-columns:250px minmax(0,1fr)}.toc{position:sticky;top:0;align-self:start;padding:var(--v) 0 0 var(--g)}.flow-contents .sec{padding-left:clamp(28px,4vw,60px)}
.nav-is-rail{display:grid;grid-template-columns:230px minmax(0,1fr)}.nav-rail{flex-direction:column;align-items:flex-start;flex-wrap:nowrap;position:sticky;top:0;height:100vh;padding:2rem 1.6rem;border:0;border-right:var(--b) solid var(--line)}.nav-rail .logo{overflow-wrap:anywhere}.nav-rail .links{flex-direction:column;margin-top:2rem}.nav-rail .meta{margin-top:auto}}
.flow-rows .sec{border-top:var(--b) solid var(--line);padding-block:calc(var(--v)*.6)}.flow-rows .sec-in{background:none!important;border:0!important;box-shadow:none!important;padding:0!important;max-width:none!important}
.links a[aria-current]{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:.35em}
.toc{font-size:.9rem;display:flex;flex-direction:column;gap:.7em}.toc a{color:var(--muted);line-height:1.4}.toc a:hover{color:var(--primary)}

.close h2{font-size:clamp(1.9rem,4.6vw,4.4rem);max-width:18ch}.close>div{display:flex;flex-direction:column;align-items:flex-start;gap:1.6em;max-width:1200px;margin-inline:auto}.close{padding:var(--v) var(--g)}
.close-panel>div{background:var(--grad);color:var(--primaryFg);border-radius:var(--r);padding:clamp(28px,5vw,72px)}.close-band{background:var(--grad);color:var(--primaryFg);text-align:center}.close-band>div{align-items:center}.close-plain{border-top:var(--b) solid var(--line)}
@media(min-width:760px){.close-split>div{flex-direction:row;justify-content:space-between;align-items:end}}
.foot{padding:2.4rem var(--g);border-top:var(--b) solid var(--line);display:flex;flex-wrap:wrap;gap:1.2em 2.4em;align-items:center;justify-content:space-between;container-type:inline-size}.foot small{color:var(--muted)}
.foot-columns{align-items:start}.foot-columns .links{flex-direction:column;gap:.1em}.foot-centered{flex-direction:column;text-align:center}.foot-centered .links{justify-content:center}.wordmark{width:100%;font:var(--wh) var(--size)/1 var(--fh);letter-spacing:-.03em;color:var(--primary);overflow-wrap:anywhere}
@media(max-width:700px){body{font-size:16px}.nav-centered,.nav-split{display:flex}.nav-boxed .links{width:100%;border-top:var(--b) solid var(--line);overflow-x:auto;flex-wrap:nowrap}.nav-boxed .links a{padding:.8rem 1rem;white-space:nowrap}.nav-boxed .links a:first-child{border:0}.nav-index .links{margin-left:0;flex-direction:row;gap:.3em 1.2em}.capsule{border-radius:22px}.nav-rail .meta{display:none}.toc{padding:var(--v) var(--g) 0}.pic-is-offset .pic{margin-right:16px}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`.replace(/\n/g, '');

    root.buildSite = buildSite;
    root.siteIcon = siteIcon;
    if (typeof module !== 'undefined') module.exports = { buildSite, siteIcon, spin, contrast, WHEEL };
})(typeof window === 'undefined' ? globalThis : window);
