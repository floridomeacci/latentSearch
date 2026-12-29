/* ==========================================
   LatentSearch — things appear out of noise
   denoise(root)      pictures and loading results: floating points that become the image
   dissolve(element)  a result that has arrived: the points let go of the text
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
        const tile = { width, height, dpr, cloud: points.cloud(start), swirl: 24, solid: 1, float: 26, landing: 0, leaving: 0, ...options };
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
        const progress = tile.landing ? Math.min((now - tile.landing) / 1100, 1) : 0;
        if (progress === 1 && !tile.leaving) tile.leaving = now;
        const vanish = tile.leaving ? Math.min((now - tile.leaving) / 550, 1) : 0;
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

    /** Points gathered where the lines of a result will be. Returns null when there is no room. */
    function lines(width, height, count) {
        const rows = [[0, 0, 40, 40, 2], [54, 5, 120, 9, 1], [54, 24, 200, 8, 1], [0, 56, width * 0.8, 20, 5], [0, 92, width, 9, 3], [0, 114, width * 0.86, 9, 3]]
            .filter(([, y, , h]) => y + h <= height);
        const draw = rows.flatMap((row, i) => Array(row[4]).fill(i));
        const out = new Float32Array(count * FIELDS);
        for (let i = 0; i < count; i++) {
            const [x, y, w, h] = rows[draw[Math.floor(Math.random() * draw.length)]] || [0, 0, width, height];
            dust(out, i, x + Math.random() * w, y + Math.random() * h);
        }
        return out;
    }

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
                if (host.classList.contains('lines')) {
                    addTile(canvas, host, lines(w, h, 1600), { float: 5 });
                    return;
                }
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

    window.dissolve = function (element) {
        points ??= create(sheet);
        if (still || !points || !element.clientWidth) return;
        const canvas = newCanvas('points');
        element.append(canvas);
        element.classList.add('arriving');
        addTile(canvas, element, lines(element.clientWidth, element.clientHeight, 1600), { float: 5, leaving: performance.now() });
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
        const motion = now => finishing ? { progress: Math.min((now - finishing) / 1200, 1), stagger: 0.5, swirl: 14, solid: Math.min((now - finishing) / 900, 1) } : waiting(now);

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
            const vanish = leaving ? Math.min((now - leaving) / 650, 1) : 0;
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
