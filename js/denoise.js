/* ==========================================
   LatentSearch — things appear out of noise
   denoise(root)      pictures and loading results: floating points that become the image
   form(element)      a search result: the points write its text, first a stand-in, then the real one
   appear(element)    a block of text or a picture sharpens from top to bottom, in its own place
   diffusePage(...)   a whole website: the points fly together into its layout, then into the page
   The points themselves are in js/points.js.
   ========================================== */
(function () {
    const { create, place, dust, FIELDS, BACK } = window.Points || { create: () => null }; // without it everything works, only plainer
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ratio = () => Math.min(devicePixelRatio || 1, 2);

    function newCanvas(className) {
        const canvas = document.createElement('canvas');
        if (className) canvas.className = className;
        canvas.setAttribute('aria-hidden', 'true');
        return canvas;
    }

    /** One point for every cell of a picture. Together they cover it completely. */
    function cells(source, sw, sh, cols, rows, step) {
        const small = newCanvas();
        small.width = cols;
        small.height = rows;
        const ctx = small.getContext('2d', { willReadFrequently: true });
        const scale = Math.max(cols / sw, rows / sh); // same crop as object-fit: cover
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, (cols - sw * scale) / 2, (rows - sh * scale) / 2, sw * scale, sh * scale);
        const { data } = ctx.getImageData(0, 0, cols, rows);
        const out = new Float32Array(cols * rows * FIELDS);
        for (let i = 0; i < cols * rows; i++) {
            out.set([(i % cols + 0.5) * step, (Math.floor(i / cols) + 0.5) * step, step + 0.8,
                data[i * 4] / 255, data[i * 4 + 1] / 255, data[i * 4 + 2] / 255, 0], i * FIELDS);
        }
        return out;
    }

    function scatter(count, width, height, visible) {
        const out = new Float32Array(count * FIELDS);
        for (let i = 0; i < count; i++) dust(out, i, Math.random() * width, Math.random() * height, Math.random() * count < visible);
        return out;
    }

    // ── Pictures and results ────────────────────────────────────────────────
    // All tiles are drawn by one hidden WebGL canvas and copied over, because browsers allow only a few of those.
    const sheet = newCanvas();
    let points; // undefined until first needed, null without WebGL
    const tiles = new Map(); // canvas -> tile
    let looping = false;

    function addTile(canvas, host, start, options) {
        const width = host.clientWidth, height = host.clientHeight, dpr = ratio();
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        if (sheet.width < canvas.width) sheet.width = canvas.width;
        if (sheet.height < canvas.height) sheet.height = canvas.height;
        const tile = { width, height, dpr, cloud: points.cloud(start, options.seeds), swirl: 24, solid: 1, float: 26, landing: 0, leaving: 0, duration: 1100, drafted: 0, ...options };
        tiles.set(canvas, tile);
        if (!looping) { looping = true; requestAnimationFrame(loop); }
        return tile;
    }

    function removeTile(canvas) {
        tiles.get(canvas)?.cloud.free();
        tiles.delete(canvas);
        canvas.remove();
    }

    function drawTile(canvas, tile, now) {
        const progress = tile.landing ? Math.min(Math.max(now - tile.landing, 0) / tile.duration, 1) : tile.drafted ? drafting(tile, now) : 0;
        if (tile.landing && progress === 1 && !tile.leaving) tile.leaving = now;
        const vanish = tile.leaving ? Math.min((now - tile.leaving) / (tile.leave || 550), 1) : 0;
        if (vanish === 1) return removeTile(canvas);
        const { bottom, top } = canvas.getBoundingClientRect();
        if (bottom < 0 || top > innerHeight) return;
        points.draw(tile.cloud, { ...tile, progress, vanish, time: still ? 0 : now / 1000, back: tile.back && !tile.leaving ? BACK : null });
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(sheet, 0, sheet.height - canvas.height, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    }

    function loop(now) {
        for (const [canvas, tile] of tiles) canvas.isConnected ? drawTile(canvas, tile, now) : removeTile(canvas);
        looping = tiles.size > 0 && !still;
        if (looping) requestAnimationFrame(loop);
    }

    // ── Search results ──────────────────────────────────────────────────────
    const RESULT_POINTS = 7000, WORDS = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]|[^\s\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g;
    const drafting = (tile, now) => still ? 1 : 0.86 * (1 - Math.exp(-Math.max(now - tile.drafted, 0) / 1000));

    /** The cells covered by the text and icon of `host`, top to bottom, for a fixed number of points. */
    function written(host, most = RESULT_POINTS) {
        const width = host.clientWidth, height = host.clientHeight, step = 2, box = host.getBoundingClientRect();
        const sheet = newCanvas(), ctx = sheet.getContext('2d');
        sheet.width = width * 2;
        sheet.height = height * 2;
        ctx.scale(2, 2);
        ctx.fillStyle = `rgb(${BACK.map(v => v * 255)})`;
        ctx.fillRect(0, 0, width, height);
        const icon = host.querySelector('.site-icon');
        if (icon) {
            const at = icon.getBoundingClientRect();
            ctx.fillStyle = getComputedStyle(icon).backgroundColor;
            ctx.fillRect(at.left - box.left, at.top - box.top, at.width, at.height);
        }
        const texts = document.createTreeWalker(host, NodeFilter.SHOW_TEXT), range = document.createRange();
        for (let node; (node = texts.nextNode());) {
            if (!node.data.trim() || node.parentElement.closest('svg')) continue;
            const style = getComputedStyle(node.parentElement);
            ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            ctx.fillStyle = style.color;
            ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
            for (const word of node.data.matchAll(WORDS)) {
                range.setStart(node, word.index);
                range.setEnd(node, word.index + word[0].length);
                const at = range.getBoundingClientRect();
                ctx.fillText(word[0], at.left - box.left, at.top - box.top + ctx.measureText(word[0]).fontBoundingBoxAscent);
            }
        }
        const all = cells(sheet, sheet.width, sheet.height, Math.ceil(width / step), Math.ceil(height / step), step), inked = [];
        for (let i = 0; i < all.length; i += FIELDS) {
            if (Math.hypot(all[i + 3] - BACK[0], all[i + 4] - BACK[1], all[i + 5] - BACK[2]) > 0.16) inked.push(i);
        }
        if (!inked.length) return null;
        const count = most === RESULT_POINTS ? most : Math.min(most, inked.length);
        const out = new Float32Array(count * FIELDS);
        for (let i = 0; i < count; i++) {
            const from = inked[Math.floor(i * inked.length / count)];
            out.set(all.subarray(from, from + FIELDS), i * FIELDS);
        }
        return out;
    }

    /**
     * Let floating points write a search result.
     * @param {Element} host
     * @param {{draft?: boolean, delay?: number, canvas?: Element}} options - `draft`: stand-in text that stays
     *   unfinished; `delay` in ms; `canvas`: from the draft this result replaces, so its points move on
     */
    window.form = function (host, { draft = false, delay = 0, canvas = null } = {}) {
        points ??= create(sheet);
        if (!points || (still && !draft) || !host.clientWidth) return;
        const now = performance.now();
        let tile = tiles.get(canvas), to;
        try { to = written(host); } catch (_err) { /* the text simply appears */ }
        if (!to) return;
        const width = host.clientWidth, height = host.clientHeight;
        if (tile) {
            const at = drafting(tile, now);
            tile.cloud.aim(place(tile.cloud, at, tile.stagger, tile.swirl), to);
            const dpr = ratio();
            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(height * dpr);
            if (sheet.width < canvas.width) sheet.width = canvas.width;
            if (sheet.height < canvas.height) sheet.height = canvas.height;
            Object.assign(tile, { width, height, dpr });
        } else {
            canvas = newCanvas('points');
            tile = addTile(canvas, host, scatter(RESULT_POINTS, width, height, 260), { float: 8, stagger: 0.5 });
            tile.cloud.aim(tile.cloud.from, to);
        }
        host.append(canvas);
        if (draft) { Object.assign(tile, { drafted: now + delay, solid: 0 }); return; }
        Object.assign(tile, { landing: now + delay, duration: 650, solid: 1 });
        // The text itself fades in by CSS, so it shows up even if drawing is paused
        host.style.setProperty('--formed', `${delay + 560}ms`);
        host.classList.add('forming');
    };

    /**
     * Let a block of text or a picture appear where it stands, from top to bottom. Nothing shows before its turn.
     * @returns {boolean} false when the effect isn't possible
     */
    window.appear = function (host, { delay = 0, duration = 900 } = {}) {
        points ??= create(sheet);
        const width = host.clientWidth, height = host.clientHeight, image = host.querySelector(':scope > img');
        if (!points || still || !width || !height) return false;
        let to;
        try {
            to = image ? cells(image, image.naturalWidth, image.naturalHeight, Math.ceil(width / 3), Math.ceil(height / 3), 3) : written(host, 18000);
        } catch (_err) { /* it simply appears */ }
        if (!to) return false;
        const count = to.length / FIELDS, from = to.slice(), seeds = new Float32Array(count * 2);
        for (let i = 0; i < count; i++) {
            const at = i * FIELDS, x = to[at], y = to[at + 1];
            from[at] = x + (Math.random() - 0.5) * 26;
            from[at + 1] = y + (Math.random() - 0.35) * 26;
            from[at + 2] = 0; // no size yet, so invisible
            from[at + 6] = 1; // faint at first
            seeds[i * 2] = 0.8 * y / height + 0.08 * x / width + 0.12 * Math.random();
            seeds[i * 2 + 1] = Math.random();
        }
        const canvas = newCanvas('points');
        const tile = addTile(canvas, host, from, { seeds, swirl: 0, float: 0, stagger: 0.6, solid: 1, duration, leave: 260 });
        tile.cloud.aim(from, to);
        tile.landing = performance.now() + delay;
        host.append(canvas);
        host.style.setProperty('--formed', `${delay + duration - 300}ms`);
        host.classList.add('forming');
        return true;
    };

    /** Start the effect on every .noise-tile inside root that doesn't have it yet. */
    window.denoise = function (root) {
        points ??= create(sheet);
        if (!points) return;
        root.querySelectorAll('.noise-tile:not([data-noise])').forEach(host => {
            host.dataset.noise = '';
            const image = host.querySelector('img');
            if (still && image) { host.querySelector('canvas')?.remove(); return; }
            let canvas = host.querySelector('canvas'); // handed over by the tile that was waiting for this picture
            let tile = tiles.get(canvas);
            if (!tile) {
                if (!canvas) host.append(canvas = newCanvas());
                const { clientWidth: w, clientHeight: h } = host;
                if (!w || !h) { canvas.remove(); return; }
                const step = Math.min(Math.max(w / 72, 3), 7), cols = Math.ceil(w / step), rows = Math.ceil(h / step);
                tile = addTile(canvas, host, scatter(cols * rows, w, h, w * h / 45), { back: true, step, cols, rows });
            }
            if (!image) return;
            const land = () => {
                if (!tiles.has(canvas)) return;
                try {
                    tile.cloud.aim(tile.cloud.from, cells(image, image.naturalWidth, image.naturalHeight, tile.cols, tile.rows, tile.step));
                    tile.landing = performance.now();
                } catch (_err) { removeTile(canvas); } // the picture itself is still there
            };
            if (image.complete && image.naturalWidth) land();
            else image.addEventListener('load', land, { once: true });
            image.addEventListener('error', () => removeTile(canvas), { once: true });
        });
    };

    // ── Whole websites ──────────────────────────────────────────────────────
    const CELLS = 210; // along the longest side of the screen

    /** Turn a page's html into an image. Web fonts and photos are missing, which the cells hide. */
    async function snapshot(html, width, height) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        doc.querySelectorAll('script, link, meta, img').forEach(node => node.remove());
        const markup = new XMLSerializer().serializeToString(doc.documentElement)
            .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
        const image = new Image();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`);
        await image.decode();
        return image;
    }

    /**
     * While waiting, only the subject forms, on black like the homepage: headline, logo, buttons, pictures.
     * Points that would become background keep floating, and dark letters are shown light so they can be read.
     * @param {Float32Array} page - every cell of the page, from cells()
     * @param {Float32Array} floating - where the points float now
     */
    function subjectOnly(page, floating, cols, rows) {
        const out = floating.slice(), light = new Float32Array(cols * rows), tally = new Map();
        for (let i = 0; i < light.length; i++) {
            const [r, g, b] = page.subarray(i * FIELDS + 3, i * FIELDS + 6);
            light[i] = 0.3 * r + 0.59 * g + 0.11 * b;
            const key = [r, g, b].map(v => Math.round(v * 12)).join();
            tally.set(key, (tally.get(key) || 0) + 1);
        }
        const [common] = [...tally].reduce((a, b) => b[1] > a[1] ? b : a); // the most used colour is the background
        const back = common.split(',').map(v => v / 12);

        // How light the surroundings are, per block: tells dark letters on a light page from a dark picture
        const block = 14, across = Math.ceil(cols / block), sum = new Float32Array(across * Math.ceil(rows / block)), seen = sum.slice();
        const blockOf = i => Math.floor(Math.floor(i / cols) / block) * across + Math.floor(i % cols / block);
        light.forEach((v, i) => { sum[blockOf(i)] += v; seen[blockOf(i)]++; });

        for (let i = 0; i < light.length; i++) {
            const at = i * FIELDS, cell = page.slice(at, at + FIELDS);
            const distance = Math.hypot(cell[3] - back[0], cell[4] - back[1], cell[5] - back[2]);
            if (distance < 0.2) continue;
            if (light[i] < 0.2) {
                if (sum[blockOf(i)] / seen[blockOf(i)] < 0.4) continue;
                cell.set([0.9, 0.9, 0.93], 3);
            } else if (light[i] < 0.35) {
                for (let k = 3; k < 6; k++) cell[k] = Math.min(1, cell[k] * 1.5 + 0.08);
            }
            out.set(cell, at);
        }
        return out;
    }

    /** A rough page in the right colours, for when the snapshot can't be made. */
    function sketch(colors, width, height) {
        const flat = newCanvas(), ctx = flat.getContext('2d');
        flat.width = width;
        flat.height = height;
        for (const [color, x, y, w, h] of [[colors.bg, 0, 0, 1, 1], [colors.ink, 0.05, 0.035, 0.14, 0.03], [colors.primary, 0.84, 0.03, 0.11, 0.045],
            [colors.ink, 0.05, 0.2, 0.6, 0.1], [colors.ink, 0.05, 0.33, 0.45, 0.1], [colors.muted, 0.05, 0.48, 0.5, 0.03], [colors.accent, 0.05, 0.62, 0.9, 0.38]]) {
            ctx.fillStyle = color;
            ctx.fillRect(x * width, y * height, w * width, h * height);
        }
        return flat;
    }

    /**
     * Cover `host` with floating points that slowly form the page while it is being written.
     * @param {Element} host
     * @param {{html: string, design: object}} draft - the page's real design with stand-in text
     * @returns {{finish: (html: string) => void, stop: () => void}}
     */
    window.diffusePage = function (host, draft) {
        const width = host.clientWidth, height = host.clientHeight, dpr = ratio();
        const canvas = newCanvas('points');
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        host.append(canvas);
        const screen = create(canvas);
        if (!screen) { canvas.remove(); return { finish() {}, stop() {} }; }

        const step = Math.max(width, height) / CELLS, cols = Math.ceil(width / step), rows = Math.ceil(height / step);
        const cloud = screen.cloud(scatter(cols * rows, width, height, width * height / 110));
        const pointer = { x: 0, y: 0, power: 0, wanted: 0 };
        const follow = e => { if (e.pointerType === 'mouse') Object.assign(pointer, { x: e.clientX, y: e.clientY, wanted: 1 }); };
        addEventListener('pointermove', follow);

        let stopped = false, formed = 0, finishing = 0, leaving = 0;
        const target = async html => {
            try { return cells(await snapshot(html, width, height), width, height, cols, rows, step); }
            catch (_err) { return cells(sketch(draft.design.colors, width, height), width, height, cols, rows, step); }
        };
        // Points land one after another, slower and slower
        const waiting = now => ({ progress: formed ? 0.97 * (1 - Math.exp(-(now - formed) / 3800)) : 0, stagger: 0.75, swirl: 46, solid: 0 });
        const motion = now => finishing ? { progress: Math.min((now - finishing) / 800, 1), stagger: 0.5, swirl: 14, solid: Math.min((now - finishing) / 600, 1) } : waiting(now);

        function stop() {
            if (stopped) return;
            stopped = true;
            removeEventListener('pointermove', follow);
            canvas.remove();
            screen.close();
        }

        function frame(now) {
            if (stopped) return;
            if (!canvas.isConnected) return stop();
            const state = motion(now);
            if (finishing && state.progress === 1 && !leaving) leaving = now;
            const vanish = leaving ? Math.min((now - leaving) / 450, 1) : 0;
            if (vanish === 1) return stop();
            pointer.power += ((finishing ? 0 : pointer.wanted) - pointer.power) * 0.08;
            screen.draw(cloud, { width, height, dpr, ...state, vanish, pointer, time: now / 1000, back: leaving ? null : BACK });
            requestAnimationFrame(frame);
        }

        target(draft.html).then(to => {
            if (stopped || finishing) return;
            cloud.aim(cloud.from, subjectOnly(to, cloud.from, cols, rows));
            formed = performance.now();
            if (still) screen.draw(cloud, { width, height, dpr, progress: 1, back: BACK });
        });
        if (!still) requestAnimationFrame(frame);

        return {
            finish(html) {
                if (still) return stop();
                target(html).then(to => {
                    if (stopped) return;
                    const now = performance.now(), { progress, stagger, swirl } = waiting(now);
                    cloud.aim(place(cloud, progress, stagger, swirl), to);
                    finishing = now;
                });
            },
            stop,
        };
    };
})();
