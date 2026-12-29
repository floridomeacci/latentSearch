/* ==========================================
   LatentSearch — things appear out of noise
   denoise(root)      pictures and loading bars: live static that sharpens into the image
   dissolve(element)  a result: covered in static that falls away
   diffusePage(...)   a whole website: noise in its own colours that turns into its layout, then the page
   ========================================== */
(function () {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const GRAIN = 160;

    function newCanvas(className) {
        const canvas = document.createElement('canvas');
        if (className) canvas.className = className;
        canvas.setAttribute('aria-hidden', 'true');
        return canvas;
    }

    /** A sheet of random cells; `pick` gives the colour of one cell. */
    function newGrain(pick) {
        const sheet = newCanvas();
        sheet.width = sheet.height = GRAIN;
        const ctx = sheet.getContext('2d');
        for (let i = 0; i < GRAIN * GRAIN; i++) {
            ctx.fillStyle = pick();
            ctx.fillRect(i % GRAIN, Math.floor(i / GRAIN), 1, 1);
        }
        return sheet;
    }

    /** Fill ctx with one cell of grain per pixel, from a random spot so that it flickers. */
    function drawGrain(ctx, grain) {
        const { width, height } = ctx.canvas;
        const dx = Math.floor(Math.random() * GRAIN), dy = Math.floor(Math.random() * GRAIN);
        for (let x = -dx; x < width; x += GRAIN) for (let y = -dy; y < height; y += GRAIN) ctx.drawImage(grain, x, y);
    }

    let shared;
    const greyGrain = () => shared ??= newGrain(() => {
        const v = Math.round(18 + Math.random() ** 3 * 120);
        return Math.random() < 0.035 ? '#dc2626' : `rgb(${v},${v},${v})`;
    });

    /** Remove the cells of a canvas in random order, then the canvas itself. */
    function fallAway(canvas, ms) {
        const ctx = canvas.getContext('2d'), { width, height } = canvas;
        const cells = Array.from({ length: width * height }, (_, i) => i);
        for (let i = cells.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [cells[i], cells[j]] = [cells[j], cells[i]];
        }
        let gone = 0;
        const start = performance.now();
        (function frame(now) {
            const until = Math.min(1, Math.max(0, now - start) / ms) * cells.length;
            for (; gone < until; gone++) ctx.clearRect(cells[gone] % width, Math.floor(cells[gone] / width), 1, 1);
            if (gone < cells.length && canvas.isConnected) requestAnimationFrame(frame);
            else canvas.remove();
        })(start);
    }

    // ── Pictures and loading bars ───────────────────────────────────────────
    const STEPS = [[7, 0.8], [11, 0.62], [18, 0.45], [30, 0.3], [52, 0.16], [90, 0.07]]; // [cells across, noise]
    const tiles = new Map(); // canvas -> { image, step }
    let timer = null;

    function tick() {
        for (const [canvas, tile] of tiles) {
            if (!canvas.isConnected) { tiles.delete(canvas); continue; }
            const ctx = canvas.getContext('2d');
            if (!tile.image) {
                drawGrain(ctx, greyGrain());
            } else if (tile.step < STEPS.length) {
                const [across, noise] = STEPS[tile.step++];
                const w = canvas.width = across;
                const h = canvas.height = Math.max(1, Math.round(across * (canvas.clientHeight / canvas.clientWidth || 1)));
                const { naturalWidth: iw, naturalHeight: ih } = tile.image;
                const scale = Math.max(w / iw, h / ih); // same crop as object-fit: cover
                ctx.drawImage(tile.image, (w - iw * scale) / 2, (h - ih * scale) / 2, iw * scale, ih * scale);
                ctx.globalAlpha = noise;
                drawGrain(ctx, greyGrain());
            } else {
                tiles.delete(canvas);
                canvas.classList.add('done');
                setTimeout(() => canvas.remove(), 350);
            }
        }
        if (!tiles.size) { clearInterval(timer); timer = null; }
    }

    /** Start the effect on every .noise-tile inside root that doesn't have it yet. */
    window.denoise = function (root) {
        root.querySelectorAll('.noise-tile:not([data-noise])').forEach(tile => {
            tile.dataset.noise = '';
            const image = tile.querySelector('img');
            if (still && image) return;
            const canvas = newCanvas();
            tile.append(canvas);
            const cell = tile.classList.contains('bar') ? 6 : Math.max(tile.clientWidth / 48, 4);
            canvas.width = Math.max(1, Math.round(tile.clientWidth / cell));
            canvas.height = Math.max(1, Math.round(tile.clientHeight / cell));
            const state = { image: null, step: 0 };
            tiles.set(canvas, state);
            if (image) {
                const ready = () => { state.image = image; };
                if (image.complete && image.naturalWidth) ready();
                else image.addEventListener('load', ready, { once: true });
                image.addEventListener('error', () => { tiles.delete(canvas); canvas.remove(); }, { once: true });
            }
        });
        if (!tiles.size) return;
        tick();
        if (!still && !timer) timer = setInterval(tick, 95);
    };

    // ── Results ─────────────────────────────────────────────────────────────
    window.dissolve = function (element) {
        if (still) return;
        const canvas = newCanvas('static');
        canvas.width = Math.ceil(element.clientWidth / 7);
        canvas.height = Math.ceil(element.clientHeight / 7);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0F0F11';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.globalAlpha = 0.6;
        drawGrain(ctx, greyGrain());
        element.append(canvas);
        fallAway(canvas, 520);
    };

    // ── Whole websites ──────────────────────────────────────────────────────
    const CELLS = 130; // along the longest side of the screen

    /** Turn a page's html into an image. Web fonts and photos are missing, which mosaic cells hide. */
    async function snapshot(html, width, height) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        doc.querySelectorAll('script, link, meta, img').forEach(node => node.remove());
        const markup = new XMLSerializer().serializeToString(doc.documentElement)
            .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
        const image = new Image();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`);
        await image.decode();
        const flat = newCanvas(); // drawn once: laying the page out again for every frame would be slow
        flat.width = Math.ceil(width / 2);
        flat.height = Math.ceil(height / 2);
        flat.getContext('2d').drawImage(image, 0, 0, flat.width, flat.height);
        return flat;
    }

    /** A rough page in the right colours, until the snapshot is ready or if it can't be made. */
    function sketch(colors, width, height) {
        const flat = newCanvas(), ctx = flat.getContext('2d');
        flat.width = Math.ceil(width / 2);
        flat.height = Math.ceil(height / 2);
        const block = (color, x, y, w, h) => {
            ctx.fillStyle = color;
            ctx.fillRect(x * flat.width, y * flat.height, w * flat.width, h * flat.height);
        };
        block(colors.bg, 0, 0, 1, 1);
        block(colors.ink, 0.05, 0.035, 0.14, 0.03);
        block(colors.primary, 0.84, 0.03, 0.11, 0.045);
        block(colors.ink, 0.05, 0.2, 0.6, 0.1);
        block(colors.ink, 0.05, 0.33, 0.45, 0.1);
        block(colors.muted, 0.05, 0.48, 0.5, 0.03);
        block(colors.accent, 0.05, 0.62, 0.9, 0.38);
        return flat;
    }

    /**
     * Cover `host` with noise that slowly turns into the page while it is being written.
     * @param {Element} host
     * @param {{html: string, design: object}} draft - the page's real design with stand-in text
     * @returns {{finish: (html: string) => void, stop: () => void}}
     */
    window.diffusePage = function (host, draft) {
        const width = host.clientWidth, height = host.clientHeight, long = Math.max(width, height);
        const { bg, ink, primary, accent, surface2 } = draft.design.colors;
        const greys = ['#0b0b0d', '#0b0b0d', '#0f0f11', '#0f0f11', '#131316', '#17171a', '#1b1b1f', '#222227', '#2c2c32'];
        const dark = [...greys, ...greys, '#3d3d45', primary];
        const mix = [...dark, bg, bg, bg, bg, surface2, surface2, surface2, ink, primary, accent];
        // Nearly black at first; the site's own colours creep in as the page clears
        const roll = () => Math.random() < clear * 1.3
            ? dark.length + Math.random() * (mix.length - dark.length) : Math.random() * dark.length;
        const canvas = newCanvas('static'), ctx = canvas.getContext('2d');
        const cols = canvas.width = Math.max(1, Math.round(CELLS * width / long));
        const rows = canvas.height = Math.max(1, Math.round(CELLS * height / long));
        const settles = Float32Array.from({ length: cols * rows }, Math.random); // when each cell turns into the page
        const mosaic = newCanvas(), mosaicCtx = mosaic.getContext('2d');
        host.append(canvas);

        let page = sketch(draft.design.colors, width, height);
        let clear = 0, waited = 0, last = performance.now(), finishing = false, stopped = false;
        const color = Uint8Array.from(settles, roll);
        const use = html => snapshot(html, width, height).then(flat => { page = flat; }, () => { /* keep the sketch */ });

        function paint() {
            // The page, coarse at first
            const detail = 0.22 + 0.78 * clear;
            mosaic.width = Math.max(1, Math.round(cols * detail));
            mosaic.height = Math.max(1, Math.round(rows * detail));
            mosaicCtx.imageSmoothingQuality = 'high';
            mosaicCtx.drawImage(page, 0, 0, mosaic.width, mosaic.height);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(mosaic, 0, 0, cols, rows);
            // Noise on the cells that have not settled. Few change at a time: a whole screen of flashing is hard to look at.
            for (let i = 0; i < settles.length; i++) {
                if (settles[i] < clear) continue;
                if (Math.random() < 0.05) color[i] = roll();
                ctx.fillStyle = mix[color[i]];
                ctx.fillRect(i % cols, Math.floor(i / cols), 1, 1);
            }
        }

        function step() {
            if (stopped || !canvas.isConnected) return;
            const now = performance.now(), passed = now - last;
            last = now;
            if (finishing) {
                clear = Math.min(1, clear + passed / 900);
            } else {
                waited += passed;
                clear = 0.8 * (1 - Math.exp(-waited / 5000)); // never quite gets there on its own
            }
            paint();
            if (clear < 1) setTimeout(step, finishing ? 55 : 95);
            else fallAway(canvas, 600);
        }

        const ready = use(draft.html);
        if (still) {
            clear = 0.45;
            paint();
            ready.then(() => { if (!stopped) paint(); });
        } else step();

        return {
            finish(html) {
                if (still) { this.stop(); return; }
                use(html).then(() => { finishing = true; });
            },
            stop() { stopped = true; canvas.remove(); },
        };
    };
})();
