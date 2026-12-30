/* ==========================================
   LatentSearch — homepage
   Points of noise that settle into the name, whatever is typed, or a generated picture.
   The points themselves are in js/points.js.
   ========================================== */
(function () {
    const stage = document.querySelector('.stage');
    const canvas = document.getElementById('noise');
    const input = document.querySelector('.home-page .search-input');
    const examples = [...document.querySelectorAll('[data-picture]')];
    const initial = Math.floor(Math.random() * examples.length);
    examples.forEach((link, index) => { link.hidden = index !== initial; });
    const featured = () => examples.find(link => !link.hidden);
    const another = document.querySelector('.another');
    another.addEventListener('click', () => {
        const previous = featured();
        const next = examples[(examples.indexOf(previous) + 1) % examples.length];
        previous.hidden = true;
        next.hidden = false;
    });

    const { place, FIELDS, create } = window.Points || {};
    const points = canvas && create?.(canvas);
    if (!points) return; // the plain text name stays

    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const COUNT = innerWidth < 700 ? 11000 : 22000;
    const ink = [244 / 255, 245 / 255, 247 / 255];
    const blue = [0.46, 0.49, 1];
    const NAME = 'LatentSearch';
    // ── Subjects ────────────────────────────────────────────────────────────
    let width = 0, height = 0, dpr = 1, area = null;
    const pad = document.createElement('canvas');
    const ctx = pad.getContext('2d', { willReadFrequently: true });

    function measure() {
        dpr = Math.min(devicePixelRatio || 1, 2);
        const host = canvas.getBoundingClientRect(), box = stage.getBoundingClientRect();
        width = host.width; height = host.height;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        // Let previews expand upwards without shifting the search field.
        const bottom = box.bottom - host.top;
        const h = Math.min(bottom, Math.max(box.height, Math.min(196, innerHeight * .24)));
        area = { x: box.left - host.left, y: bottom - h, w: box.width, h, fontSize: parseFloat(getComputedStyle(stage).fontSize) };
    }

    /** Points that are not part of the subject float around as faint noise. Small screens show fewer. */
    function scatter(list, i) {
        const visible = Math.random() < Math.min(.09, width * height / (COUNT * 1600));
        list.set([Math.random() * width, Math.random() * height, visible ? 1 + Math.random() : 0,
            ...(Math.random() < .6 ? blue : ink), 1], i * FIELDS);
    }

    /** Give each found spot to a random point, and turn the rest into dust. */
    function assign(spots) {
        const next = new Float32Array(COUNT * FIELDS);
        for (let i = spots.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [spots[i], spots[j]] = [spots[j], spots[i]];
        }
        for (let i = 0; i < COUNT; i++) spots[i] ? next.set(spots[i], i * FIELDS) : scatter(next, i);
        return next;
    }

    /** Walk a grid over the pad, at a spacing that uses most of the points. */
    function sample(pick, wanted, minPixels = 2) {
        const { data } = ctx.getImageData(0, 0, pad.width, pad.height);
        const scale = pad.width / area.w;
        const read = (x, y) => {
            const at = (Math.floor(y * scale) * pad.width + Math.floor(x * scale)) * 4;
            return pick(data[at] / 255, data[at + 1] / 255, data[at + 2] / 255, data[at + 3] / 255);
        };
        // Whole screen pixels only, otherwise the grid shows a plaid pattern
        const whole = step => Math.max(minPixels, Math.ceil(step * dpr)) / dpr;
        const scan = step => {
            const size = step * dpr > 4 ? step - 1 / dpr : step; // a gap between small points would dim them
            const spots = [];
            for (let y = step / 2; y < area.h; y += step) {
                for (let x = step / 2; x < area.w; x += step) {
                    const color = read(x, y);
                    if (color) spots.push([area.x + x, area.y + y, size, ...color, 0]);
                }
            }
            return spots;
        };
        const rough = scan(4).length;
        return assign(scan(whole(4 * Math.sqrt(rough / wanted))).slice(0, COUNT));
    }

    function clearPad() {
        pad.width = Math.round(area.w * 2);
        pad.height = Math.round(area.h * 2);
        ctx.scale(2, 2);
    }

    function textPoints(text) {
        clearPad();
        const words = text.replace(/\s+/g, ' ').trim().slice(0, 80).split(' ');
        const font = size => {
            ctx.font = `700 ${size}px "Space Grotesk", Inter, sans-serif`;
            ctx.letterSpacing = `${-size * .03}px`;
        };
        const lay = size => {
            font(size);
            const lines = [''];
            for (const word of words) {
                const joined = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
                if (lines.at(-1) && ctx.measureText(joined).width > area.w * 0.98) lines.push(word);
                else lines[lines.length - 1] = joined;
            }
            return lines;
        };
        let size = area.fontSize, lines = lay(size);
        while (size > 12 && (lines.length * size * 1.08 > area.h || lines.some(l => ctx.measureText(l).width > area.w * 0.98))) {
            size *= 0.94;
            lines = lay(size);
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = '#fff';
        lines.forEach((line, i) => ctx.fillText(line, area.w / 2, area.h - size * 0.26 - (lines.length - 1 - i) * size * 1.08));
        return sample((r, g, b, a) => a > 0.4 && ink, COUNT * 0.85, 1);
    }

    function picturePoints(image) {
        clearPad();
        const scale = Math.min(area.w / image.width, area.h / image.height);
        const w = image.width * scale, h = image.height * scale;
        ctx.drawImage(image, (area.w - w) / 2, (area.h - h) / 2, w, h);
        // Dark parts are left out, so the picture dissolves into the page
        return sample((r, g, b, a) => a > 0.5 && r + g + b > 0.24 && [r, g, b], COUNT * 0.86);
    }

    // ── Changing subject ────────────────────────────────────────────────────
    let started = 0, duration = 1, subject = '', typing;
    const progress = now => still ? 1 : Math.min((now - started) / duration, 1);

    let cloud;
    function become(next, ms) {
        const now = performance.now();
        cloud.aim(place(cloud, progress(now), 0.45, 46), next);
        started = now;
        duration = ms;
        if (still) draw(now);
        else wake();
    }

    const pictures = new Map();
    function loadPicture(link) {
        if (!pictures.has(link)) {
            const image = new Image();
            image.src = link.dataset.picture;
            pictures.set(link, image.decode().then(() => image));
        }
        return pictures.get(link);
    }

    function mark(link) { examples.forEach(a => a.classList.toggle('showing', a === link)); }

    function showText(ms = 1000) {
        const text = input.value.trim() || NAME;
        mark(null);
        if (subject === text) return;
        subject = text;
        become(textPoints(text), ms);
    }

    async function showPicture(link) {
        clearTimeout(typing);
        const wanted = subject = link.dataset.picture;
        mark(link);
        try {
            const image = await loadPicture(link);
            if (subject === wanted) become(picturePoints(image), 1500);
        } catch (_err) { if (subject === wanted) showText(); }
    }

    // ── Drawing loop, stopped while the tab is hidden ───────────────────────
    const pointer = { x: -999, y: -999, power: 0, wanted: 0 };
    let pending = false;
    function wake() {
        if (pending || still || !cloud) return;
        pending = true;
        requestAnimationFrame(draw);
    }
    function draw(now) {
        pending = false;
        pointer.power += (pointer.wanted - pointer.power) * 0.08;
        points.draw(cloud, { width, height, dpr, progress: progress(now), pointer, time: still ? 0 : now / 1000 });
        if (progress(now) < 1 || Math.abs(pointer.wanted - pointer.power) > .005) wake();
    }

    // ── What the visitor does ───────────────────────────────────────────────
    let busyUntil = 0;
    const busy = ms => { busyUntil = performance.now() + ms; };

    another.addEventListener('click', () => {
        if (!cloud) return;
        busy(4000);
        showPicture(featured());
    });
    input.addEventListener('input', () => {
        if (!cloud) return;
        busy(8000);
        clearTimeout(typing);
        typing = setTimeout(showText, 110);
    });
    examples.forEach(link => {
        for (const event of ['pointerenter', 'focus']) link.addEventListener(event, () => { if (cloud) { busy(1e9); showPicture(link); } });
        for (const event of ['pointerleave', 'blur']) link.addEventListener(event, () => { if (cloud) { busy(5000); showText(); } });
    });
    addEventListener('pointermove', e => {
        if (still || e.pointerType !== 'mouse') return;
        const host = canvas.getBoundingClientRect();
        Object.assign(pointer, { x: e.clientX - host.left, y: e.clientY - host.top, wanted: 1 });
        wake();
    });
    document.documentElement.addEventListener('pointerleave', () => { pointer.wanted = 0; wake(); });

    let resizing;
    new ResizeObserver(() => {
        clearTimeout(resizing);
        resizing = setTimeout(() => {
            if (!cloud || Math.abs(canvas.clientWidth - width) + Math.abs(canvas.clientHeight - height) < 2) return;
            measure();
            subject = '';
            showText(500);
        }, 150);
    }).observe(canvas);

    // Left alone, it shows an example now and then and returns to the name
    function idle() {
        if (document.hidden || performance.now() < busyUntil) return;
        if (input.value) return showText();
        if (subject === NAME) showPicture(featured());
        else showText(1300);
    }

    Promise.race([document.fonts.load('700 56px "Space Grotesk"', NAME).catch(() => []), new Promise(r => setTimeout(r, 1500))]).then(() => {
        measure();
        const start = new Float32Array(COUNT * FIELDS);
        for (let i = 0; i < COUNT; i++) scatter(start, i);
        cloud = points.cloud(start);
        document.body.classList.add('noise-on');
        showText(1350);
        if (still) return;
        setInterval(idle, 5200);
    });
})();
