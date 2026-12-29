/* ==========================================
   LatentSearch — pictures appear out of noise
   Every .noise-tile shows live static until its <img> has loaded, then sharpens into it.
   ========================================== */
(function () {
    const STEPS = [[7, 0.8], [11, 0.62], [18, 0.45], [30, 0.3], [52, 0.16], [90, 0.07]]; // [blocks across, noise]
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tiles = new Map(); // canvas -> { image, step }
    const grain = document.createElement('canvas');
    grain.width = grain.height = 48;
    const grainCtx = grain.getContext('2d');
    const pixels = grainCtx.createImageData(48, 48);
    let timer = null;

    function shuffleGrain() {
        const px = new Uint32Array(pixels.data.buffer);
        for (let i = 0; i < px.length; i++) {
            const v = 18 + Math.random() ** 3 * 120;
            px[i] = (Math.random() < 0.035 ? 0xff2626dc : 0xff000000 | v << 16 | v << 8 | v) >>> 0; // ABGR
        }
        grainCtx.putImageData(pixels, 0, 0);
    }

    function tick() {
        shuffleGrain();
        for (const [canvas, tile] of tiles) {
            if (!canvas.isConnected) { tiles.delete(canvas); continue; }
            const ctx = canvas.getContext('2d');
            if (!tile.image) {
                ctx.drawImage(grain, 0, 0, canvas.width, canvas.height);
            } else if (tile.step < STEPS.length) {
                const [across, noise] = STEPS[tile.step++];
                const ratio = canvas.clientHeight / canvas.clientWidth || 1;
                const w = canvas.width = across, h = canvas.height = Math.max(1, Math.round(across * ratio));
                const { naturalWidth: iw, naturalHeight: ih } = tile.image;
                const scale = Math.max(w / iw, h / ih); // same crop as object-fit: cover
                ctx.drawImage(tile.image, (w - iw * scale) / 2, (h - ih * scale) / 2, iw * scale, ih * scale);
                ctx.globalAlpha = noise;
                ctx.drawImage(grain, 0, 0, w, h);
            } else {
                tiles.delete(canvas);
                canvas.classList.add('done');
                setTimeout(() => canvas.remove(), 350);
            }
        }
        if (!tiles.size) { clearInterval(timer); timer = null; }
    }

    /** Start the effect on every tile inside root that doesn't have it yet. */
    window.denoise = function (root) {
        root.querySelectorAll('.noise-tile:not([data-noise])').forEach(tile => {
            tile.dataset.noise = '';
            const image = tile.querySelector('img');
            if (still && image) return;
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 48;
            tile.append(canvas);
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
})();
