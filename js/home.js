/* ==========================================
   LatentSearch — homepage
   Points of noise that settle into the name, whatever is typed, or a generated picture.
   The browser only recalculates points when the subject changes; the graphics card moves them.
   ========================================== */
(function () {
    const stage = document.querySelector('.stage');
    const canvas = document.getElementById('noise');
    const input = document.querySelector('.home-page .search-input');
    const examples = [...document.querySelectorAll('.examples a')];
    const gl = canvas?.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) return; // the plain text name stays

    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const COUNT = innerWidth < 700 ? 11000 : 22000;
    const NAME = 'LatentSearch';
    const RED = [0.90, 0.17, 0.17];
    const FIELDS = 7; // x, y, size, r, g, b, drift

    // ── Drawing ─────────────────────────────────────────────────────────────
    // `place` in JavaScript below repeats the first lines of main(), so a change halfway starts from where points are.
    const VERTEX = `
        attribute vec3 aFrom, aTo; attribute vec4 aFromColor, aToColor; attribute vec2 aSeed;
        uniform vec2 uSize; uniform vec3 uPointer; uniform float uProgress, uTime, uDpr;
        varying vec4 vColor;
        void main() {
            float p = clamp((uProgress - aSeed.x * .45) / .55, 0., 1.);
            float e = 1. - pow(1. - p, 4.);
            vec3 at = mix(aFrom, aTo, e);
            float angle = aSeed.y * 6.2832 + e * 4.;
            at.xy += vec2(cos(angle), sin(angle)) * sin(e * 3.1416) * 46.;
            vec4 color = mix(aFromColor, aToColor, e);
            float drift = color.a;
            at.xy += vec2(sin(uTime * .23 + aSeed.y * 40.), cos(uTime * .19 + aSeed.x * 40.)) * 26. * drift;
            vec2 away = at.xy - uPointer.xy;
            at.xy += normalize(away + .001) * exp(-dot(away, away) / 5200.) * 30. * uPointer.z;
            float flicker = .5 + .5 * sin(uTime * (1. + aSeed.x * 2.) + aSeed.y * 60.);
            vColor = vec4(color.rgb, mix(.84 + .16 * flicker, .10 + .38 * flicker * aSeed.x, drift));
            vColor.a *= step(.3, at.z);
            gl_Position = vec4(at.x / uSize.x * 2. - 1., 1. - at.y / uSize.y * 2., 0., 1.);
            gl_PointSize = max(at.z * uDpr, 1.);
        }`;
    const FRAGMENT = 'precision mediump float; varying vec4 vColor; void main() { gl_FragColor = vColor; }';

    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(15 / 255, 15 / 255, 17 / 255, 1);

    const uniform = name => gl.getUniformLocation(program, name);
    const u = Object.fromEntries(['uSize', 'uPointer', 'uProgress', 'uTime', 'uDpr'].map(n => [n, uniform(n)]));
    const buffers = { from: gl.createBuffer(), to: gl.createBuffer(), seed: gl.createBuffer() };
    const seeds = Float32Array.from({ length: COUNT * 2 }, Math.random);
    let from = new Float32Array(COUNT * FIELDS), to = new Float32Array(COUNT * FIELDS);

    function attribute(name, buffer, size, stride, offset) {
        const at = gl.getAttribLocation(program, name);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
    }
    attribute('aSeed', buffers.seed, 2, 2, 0);
    gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
    attribute('aFrom', buffers.from, 3, FIELDS, 0);
    attribute('aFromColor', buffers.from, 4, FIELDS, 3);
    attribute('aTo', buffers.to, 3, FIELDS, 0);
    attribute('aToColor', buffers.to, 4, FIELDS, 3);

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
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(u.uSize, width, height);
        gl.uniform1f(u.uDpr, dpr);
        area = { x: Math.floor(box.left - host.left), y: Math.floor(box.top - host.top), w: box.width, h: box.height };
    }

    /** Points that are not part of the subject float around as faint noise. Small screens need fewer; the rest get size 0. */
    function dust(list, i) {
        const shown = Math.random() < width * height / 190 / (COUNT * 0.3);
        list.set([Math.random() * width, Math.random() * height, shown ? 1 + Math.random() * 1.6 : 0,
            ...(Math.random() < 0.22 ? RED : [0.75, 0.75, 0.8]), 1], i * FIELDS);
    }

    /** Give each found spot to a random point, and turn the rest into dust. */
    function assign(spots) {
        const next = new Float32Array(COUNT * FIELDS);
        for (let i = spots.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [spots[i], spots[j]] = [spots[j], spots[i]];
        }
        for (let i = 0; i < COUNT; i++) spots[i] ? next.set(spots[i], i * FIELDS) : dust(next, i);
        return next;
    }

    /** Walk a grid over the pad, at a spacing that uses most of the points. */
    function sample(pick, wanted) {
        const { data } = ctx.getImageData(0, 0, pad.width, pad.height);
        const scale = pad.width / area.w;
        const read = (x, y) => {
            const at = (Math.floor(y * scale) * pad.width + Math.floor(x * scale)) * 4;
            return pick(data[at] / 255, data[at + 1] / 255, data[at + 2] / 255, data[at + 3] / 255);
        };
        // Whole screen pixels only, otherwise the grid shows a plaid pattern
        const whole = step => Math.max(2, Math.ceil(step * dpr)) / dpr;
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
        const font = size => { ctx.font = `700 ${size}px Sora, "Plus Jakarta Sans", sans-serif`; };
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
        let size = Math.min(area.h * 0.62, area.w * 0.2), lines = lay(size);
        while (size > 12 && (lines.length * size * 1.08 > area.h || lines.some(l => ctx.measureText(l).width > area.w * 0.98))) {
            size *= 0.94;
            lines = lay(size);
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = '#fff';
        lines.forEach((line, i) => ctx.fillText(line, area.w / 2, area.h - size * 0.26 - (lines.length - 1 - i) * size * 1.08));
        return sample((r, g, b, a) => a > 0.5 && RED, COUNT * 0.62);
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

    function place(now) {
        const at = progress(now), out = new Float32Array(COUNT * FIELDS);
        for (let i = 0; i < COUNT; i++) {
            const p = Math.min(Math.max((at - seeds[i * 2] * 0.45) / 0.55, 0), 1), e = 1 - (1 - p) ** 4;
            for (let k = i * FIELDS, end = k + FIELDS; k < end; k++) out[k] = from[k] + (to[k] - from[k]) * e;
            const angle = seeds[i * 2 + 1] * 6.2832 + e * 4, swirl = Math.sin(e * 3.1416) * 46;
            out[i * FIELDS] += Math.cos(angle) * swirl;
            out[i * FIELDS + 1] += Math.sin(angle) * swirl;
        }
        return out;
    }

    function become(points, ms) {
        const now = performance.now();
        from = place(now);
        to = points;
        started = now;
        duration = ms;
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers.from);
        gl.bufferData(gl.ARRAY_BUFFER, from, gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers.to);
        gl.bufferData(gl.ARRAY_BUFFER, to, gl.DYNAMIC_DRAW);
        if (still) draw(now);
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
    function draw(now) {
        pointer.power += (pointer.wanted - pointer.power) * 0.08;
        gl.uniform3f(u.uPointer, pointer.x, pointer.y, pointer.power);
        gl.uniform1f(u.uProgress, progress(now));
        gl.uniform1f(u.uTime, still ? 0 : now / 1000);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.POINTS, 0, COUNT);
        if (!still) requestAnimationFrame(draw);
    }

    // ── What the visitor does ───────────────────────────────────────────────
    let busyUntil = 0, turn = 0;
    const busy = ms => { busyUntil = performance.now() + ms; };

    input.addEventListener('input', () => {
        busy(8000);
        clearTimeout(typing);
        typing = setTimeout(showText, 110);
    });
    examples.forEach(link => {
        for (const event of ['pointerenter', 'focus']) link.addEventListener(event, () => { busy(1e9); showPicture(link); });
        for (const event of ['pointerleave', 'blur']) link.addEventListener(event, () => { busy(5000); showText(); });
    });
    addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse') return;
        const host = canvas.getBoundingClientRect();
        Object.assign(pointer, { x: e.clientX - host.left, y: e.clientY - host.top, wanted: 1 });
    });
    document.documentElement.addEventListener('pointerleave', () => { pointer.wanted = 0; });

    let resizing;
    new ResizeObserver(() => {
        clearTimeout(resizing);
        resizing = setTimeout(() => {
            if (!width || Math.abs(canvas.clientWidth - width) + Math.abs(canvas.clientHeight - height) < 2) return;
            measure();
            subject = '';
            showText(500);
        }, 150);
    }).observe(canvas);

    // Left alone, it shows an example now and then and returns to the name
    function idle() {
        if (document.hidden || input.value || performance.now() < busyUntil) return;
        if (subject === NAME) showPicture(examples[turn++ % examples.length]);
        else showText(1300);
    }

    Promise.race([document.fonts.load('700 100px Sora', NAME), new Promise(r => setTimeout(r, 1500))]).then(() => {
        measure();
        for (let i = 0; i < COUNT; i++) dust(to, i);
        started = -1e9;
        document.body.classList.add('noise-on');
        showText(1900);
        if (still) return;
        requestAnimationFrame(draw);
        setInterval(idle, 5200);
    });
})();
