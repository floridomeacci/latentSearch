/* ==========================================
   LatentSearch — the noise
   Thousands of floating points that fly together into words, pictures and pages.
   Used by js/home.js and js/denoise.js. The graphics card moves the points;
   JavaScript only works out where they should go when the subject changes.
   ========================================== */
(function () {
    const FIELDS = 7; // x, y, size, r, g, b, drift (1 = floating noise, 0 = part of the subject)
    const RED = [0.90, 0.17, 0.17];

    // `place` in JavaScript below repeats the first lines of main(), so a change halfway starts from where points are.
    const VERTEX = `
        attribute vec3 aFrom, aTo; attribute vec4 aFromColor, aToColor; attribute vec2 aSeed;
        uniform vec2 uSize; uniform vec3 uPointer;
        uniform float uProgress, uStagger, uSwirl, uFloat, uSolid, uVanish, uTime, uDpr;
        varying vec4 vColor;
        void main() {
            float p = clamp((uProgress - aSeed.x * uStagger) / (1. - uStagger), 0., 1.);
            float e = 1. - pow(1. - p, 4.);
            vec3 at = mix(aFrom, aTo, e);
            float angle = aSeed.y * 6.2832 + e * 4.;
            at.xy += vec2(cos(angle), sin(angle)) * sin(e * 3.1416) * uSwirl;
            vec4 color = mix(aFromColor, aToColor, e);
            float drift = color.a;
            at.xy += vec2(sin(uTime * .23 + aSeed.y * 40.), cos(uTime * .19 + aSeed.x * 40.)) * uFloat * drift;
            vec2 away = at.xy - uPointer.xy;
            at.xy += normalize(away + .001) * exp(-dot(away, away) / 5200.) * 30. * uPointer.z;
            at.z *= 1. - smoothstep(aSeed.y * .7, aSeed.y * .7 + .3, uVanish);
            float flicker = .5 + .5 * sin(uTime * (1. + aSeed.x * 2.) + aSeed.y * 60.);
            float landed = mix(.84 + .16 * flicker, 1., uSolid);
            vColor = vec4(color.rgb, mix(landed, .10 + .38 * flicker * aSeed.x + .3 * uSolid, drift));
            vColor.a *= step(.3, at.z);
            gl_Position = vec4(at.x / uSize.x * 2. - 1., 1. - at.y / uSize.y * 2., 0., 1.);
            gl_PointSize = max(at.z * uDpr, 1.);
        }`;
    const FRAGMENT = 'precision mediump float; varying vec4 vColor; void main() { gl_FragColor = vColor; }';
    const UNIFORMS = ['uSize', 'uPointer', 'uProgress', 'uStagger', 'uSwirl', 'uFloat', 'uSolid', 'uVanish', 'uTime', 'uDpr'];

    /** Write one floating point into `list`. Size 0 keeps it out of sight until it is needed. */
    function dust(list, i, x, y, shown = true) {
        list.set([x, y, shown ? 1 + Math.random() * 1.6 : 0, ...(Math.random() < 0.22 ? RED : [0.75, 0.75, 0.8]), 1], i * FIELDS);
    }

    /** Where every point of a cloud is right now. */
    function place({ count, seeds, from, to }, progress, stagger, swirl) {
        const out = new Float32Array(count * FIELDS);
        for (let i = 0; i < count; i++) {
            const p = Math.min(Math.max((progress - seeds[i * 2] * stagger) / (1 - stagger), 0), 1), e = 1 - (1 - p) ** 4;
            for (let k = i * FIELDS, end = k + FIELDS; k < end; k++) out[k] = from[k] + (to[k] - from[k]) * e;
            const angle = seeds[i * 2 + 1] * 6.2832 + e * 4, reach = Math.sin(e * 3.1416) * swirl;
            out[i * FIELDS] += Math.cos(angle) * reach;
            out[i * FIELDS + 1] += Math.sin(angle) * reach;
        }
        return out;
    }

    /** Draw clouds of points on a canvas. Null when the browser has no WebGL. */
    function create(canvas) {
        const gl = canvas.getContext('webgl', { antialias: false, powerPreference: 'low-power' });
        if (!gl) return null;
        const program = gl.createProgram();
        for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            gl.attachShader(program, shader);
        }
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
        gl.useProgram(program);
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        const u = Object.fromEntries(UNIFORMS.map(n => [n, gl.getUniformLocation(program, n)]));
        const slots = [['aSeed', 'seed', 2, 2, 0], ['aFrom', 'from', 3, FIELDS, 0], ['aFromColor', 'from', 4, FIELDS, 3],
            ['aTo', 'to', 3, FIELDS, 0], ['aToColor', 'to', 4, FIELDS, 3]].map(([name, ...rest]) => [gl.getAttribLocation(program, name), ...rest]);
        slots.forEach(([at]) => gl.enableVertexAttribArray(at));

        const upload = (buffer, data) => { gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); };

        return {
            /** `start` holds FIELDS numbers for every point. `seeds`: two per point, the first decides who moves first. */
            cloud(start, seeds = Float32Array.from({ length: start.length / FIELDS * 2 }, Math.random)) {
                const count = start.length / FIELDS;
                const buffers = { seed: gl.createBuffer(), from: gl.createBuffer(), to: gl.createBuffer() };
                upload(buffers.seed, seeds);
                const cloud = {
                    count, seeds, buffers,
                    aim(from, to) {
                        cloud.from = from;
                        cloud.to = to;
                        upload(buffers.from, from);
                        upload(buffers.to, to);
                    },
                    free() { Object.values(buffers).forEach(b => gl.deleteBuffer(b)); },
                };
                cloud.aim(start, start);
                return cloud;
            },
            /** Draws in the bottom left `width` × `height` (CSS pixels) of the canvas. */
            draw(cloud, { width, height, dpr, progress, stagger = 0.45, swirl = 46, float = 26, solid = 0, vanish = 0, time = 0,
                pointer = { x: 0, y: 0, power: 0 }, back = null }) {
                for (const [at, buffer, size, stride, offset] of slots) {
                    gl.bindBuffer(gl.ARRAY_BUFFER, cloud.buffers[buffer]);
                    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
                }
                gl.viewport(0, 0, Math.round(width * dpr), Math.round(height * dpr));
                gl.uniform2f(u.uSize, width, height);
                gl.uniform3f(u.uPointer, pointer.x, pointer.y, pointer.power);
                for (const [name, value] of [['uProgress', progress], ['uStagger', stagger], ['uSwirl', swirl], ['uFloat', float],
                    ['uSolid', solid], ['uVanish', vanish], ['uTime', time], ['uDpr', dpr]]) gl.uniform1f(u[name], value);
                gl.clearColor(...(back ? [...back, 1] : [0, 0, 0, 0]));
                gl.clear(gl.COLOR_BUFFER_BIT);
                gl.drawArrays(gl.POINTS, 0, cloud.count);
            },
            /** Give the graphics memory back; browsers allow only a few of these at once. */
            close() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
        };
    }

    window.Points = { create, place, dust, FIELDS, RED, BACK: [15 / 255, 15 / 255, 17 / 255] };
})();
