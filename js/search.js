/* ==========================================
   LatentSearch — Search Results JS
   Streams generated results from the API
   ========================================== */

// The effects are decoration: searching must work even if their scripts did not load
window.denoise ??= () => {};
window.form ??= () => {};
window.diffusePage ??= () => ({ finish() {}, stop() {} });
window.Track ??= { send() {}, show() {} };
window.askApi ??= (...request) => fetch(...request);

let currentPage = 1;
let currentQuery = '';
let isImageMode = false;
let isLucky = false;
const MAX_PAGE = 50; // Mirrors the API limit in server.py
const CACHE_PREFIX = 'latentsearch:v5';

// Older cache versions hold image links that have since expired
try {
    Object.keys(localStorage)
        .filter(k => k.startsWith('latentsearch:') && !k.startsWith(CACHE_PREFIX))
        .forEach(k => localStorage.removeItem(k));
} catch (_err) { /* storage unavailable */ }

function triggerLucky() {
    setTimeout(() => {
        const first = document.querySelector('.result-link');
        if (first) first.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    }, 400);
}

/**
 * GET an event stream and call onEvent with each JSON message.
 * Uses fetch rather than EventSource so error messages can be read and a
 * dropped connection does not silently start a second generation.
 */
async function streamEvents(path, params, onEvent) {
    const resp = await window.askApi(`${window.API_BASE || ''}${path}?${new URLSearchParams(params)}`);
    if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data.error || `Request failed (${resp.status})`);
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        buffer += decoder.decode(value, { stream: true });
        const messages = buffer.split('\n\n');
        buffer = messages.pop();
        messages.forEach(m => {
            if (m.startsWith('data: ')) onEvent(JSON.parse(m.slice(6)));
        });
    }
}

function makeCacheKey(kind, query, page) {
    return `${CACHE_PREFIX}:${kind}:${(query || '').trim().toLowerCase()}:${page}`;
}

function readCache(key) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
    } catch (_err) {
        return null;
    }
}

function writeCache(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify({ ...value, _ts: Date.now() }));
    } catch (_err) {
        // ignore storage failures
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const params = new URLSearchParams(window.location.search);
    currentQuery = (params.get('q') || '').trim();
    isImageMode = params.get('tbm') === 'isch';
    isLucky = params.get('lucky') === '1';
    currentPage = Math.min(MAX_PAGE, Math.max(1, parseInt(params.get('page'), 10) || 1));

    const searchInput = document.getElementById('results-search-input');
    const clearBtn = document.getElementById('clear-btn');

    // Fill search box
    if (searchInput && currentQuery) {
        searchInput.value = currentQuery;
        if (clearBtn) clearBtn.style.display = 'flex';
    }

    if (siteFromPath()) return; // a shared link: the page viewer takes over

    document.title = currentQuery
        ? `${currentQuery} - LatentSearch ${t(isImageMode ? 'images' : 'searchBtn')}`
        : 'LatentSearch';

    const all = document.getElementById('nav-all');
    const images = document.getElementById('nav-images');
    (isImageMode ? images : all).setAttribute('aria-current', 'page');
    const syncTabs = () => {
        const q = searchInput.value.trim() || currentQuery;
        all.href = '/search?' + new URLSearchParams({ q });
        images.href = '/search?' + new URLSearchParams({ q, tbm: 'isch' });
    };
    searchInput.addEventListener('input', syncTabs);
    syncTabs();

    if (isImageMode) {
        const mode = document.createElement('input');
        Object.assign(mode, { type: 'hidden', name: 'tbm', value: 'isch' });
        searchInput.form.append(mode);
        showImageResults(currentQuery, currentPage);
    } else {
        showWebResults(currentQuery, currentPage);
    }
});

function interrupted(status, count, label, detail = '', retryAction = () => location.reload()) {
    status.textContent = [count && `${t(label)} · ${count}`, t('interrupted'), detail].filter(Boolean).join(' ');
    const retry = document.createElement('button');
    retry.className = 'retry';
    retry.textContent = t('retry');
    retry.onclick = retryAction;
    status.append(retry);
}

// ==========================================
// WEB RESULTS
// ==========================================
async function showWebResults(query, page) {
    const resultsMain = document.getElementById('results-main');
    const imagesMain = document.getElementById('images-main');
    if (resultsMain) resultsMain.style.display = 'block';
    if (imagesMain) imagesMain.style.display = 'none';

    const statsEl = document.getElementById('results-stats');
    const resultsEl = document.getElementById('search-results');
    const highlightsContainer = document.getElementById('image-highlights-container');
    const cacheKey = makeCacheKey('web', query, page);
    const showCount = count => {
        statsEl.textContent = `${t('sites')} · ${count}`;
        updatePagination(page);
    };

    // Keep reading and keyboard order aligned as the sidebar collapses.
    const compact = matchMedia('(max-width: 1024px)');
    function positionHighlights() {
        const first = resultsEl.querySelector('.result-item');
        if (compact.matches && first) first.after(highlightsContainer);
        else resultsEl.before(highlightsContainer);
    }
    compact.addEventListener('change', positionHighlights);

    if (!query) {
        statsEl.textContent = t('empty');
        return;
    }

    Track.show('results', { search: query });
    const cachedWeb = readCache(cacheKey);
    if (cachedWeb && Array.isArray(cachedWeb.results) && cachedWeb.results.length) {
        Track.send('reopen', { what: 'results', search: query });
        showCount(cachedWeb.results.length);
        if (resultsEl) {
            resultsEl.innerHTML = renderWebResultsHtml(cachedWeb.results);
            [...resultsEl.children].forEach((item, i) => form(item, { delay: i * 70 }));
        }
        renderImageHighlights(query, highlightsContainer, cachedWeb.imageHighlights || [], 0);
        positionHighlights();
        if (isLucky) triggerLucky();
        return;
    }

    // Show loading skeleton
    renderImageHighlights(query, highlightsContainer, [], 3);
    const example = prompts.find(key => messages[key].includes(query));
    if (example && page === 1) {
        const tile = highlightsContainer.querySelector('.noise-tile');
        tile.style.setProperty('--preview', `url("/assets/home/${example}.webp")`);
        tile.classList.add('preview');
    }
    if (resultsEl) {
        resultsEl.innerHTML = renderDrafts(10);
        [...resultsEl.children].forEach((draft, i) => form(draft, { draft: true, delay: i * 260 }));
    }

    positionHighlights();
    statsEl.textContent = t('writing');

    const results = [];
    const imageHighlights = [];

    // Results are written from top to bottom, one after another, however quickly they arrive
    const PACE = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 130;
    let nextAt = 0;
    const placeResult = (data) => {
        const now = performance.now();
        const delay = Math.max(nextAt - now, 0);
        nextAt = now + delay + PACE;
        setTimeout(() => {
            const draft = resultsEl.querySelector('.draft');
            const holder = document.createElement('div');
            holder.innerHTML = renderWebResultsHtml([data]);
            const item = holder.firstElementChild;
            if (draft) draft.replaceWith(item); else resultsEl.append(item);
            form(item, { canvas: draft?.querySelector('canvas') });
            if (isLucky && item === resultsEl.querySelector('.result-item')) triggerLucky();
        }, delay);
    };
    const clearDrafts = () => setTimeout(
        () => resultsEl?.querySelectorAll('.draft').forEach(d => d.remove()), Math.max(nextAt - performance.now(), 0) + 50);
    let textDone = false;
    let failure = '';
    try {
        await streamEvents('/api/search/stream', { query, page }, ({ type, data }) => {
            if (type === 'result') {
                results.push(data);
                if (resultsEl) placeResult(data);
            } else if (type === 'text_done') {
                textDone = true;
                clearDrafts();
                if (results.length) showCount(results.length);
            } else if (type === 'image') {
                imageHighlights.push(data);
                renderImageHighlights(query, highlightsContainer, imageHighlights, 3 - imageHighlights.length);
            } else if (type === 'error') {
                throw new Error(data);
            }
        });
        if (textDone && results.length) {
            writeCache(cacheKey, { results, imageHighlights });
        }
    } catch (err) {
        console.error('Search error:', err);
        if (!(err instanceof TypeError)) failure = err.message;
    } finally {
        renderImageHighlights(query, highlightsContainer, imageHighlights, 0);
        if (!textDone || !results.length) {
            clearDrafts();
            interrupted(statsEl, results.length, 'sites', failure);
        }
    }
}

/** The picture panel: finished images first, then `waiting` tiles of live noise. Finished tiles are left alone. */
function renderImageHighlights(query, containerEl, images, waiting) {
    if (!containerEl) return;
    images = images.slice(0, 3);
    images.forEach(img => { if (img.url && !imagePool.includes(img.url)) imagePool.push(img.url); });
    if (!images.length && !waiting) {
        containerEl.innerHTML = '';
        return;
    }
    const href = `/search?q=${encodeURIComponent(query)}&tbm=isch`;
    if (!containerEl.querySelector('.image-highlights-grid')) {
        containerEl.innerHTML = `
            <div class="image-highlights-header">
                <h2>${t('images')}</h2>
                <a href="${href}">${t('more')}</a>
            </div>
            <div class="image-highlights-grid"></div>`;
    }
    const grid = containerEl.querySelector('.image-highlights-grid');
    const tiles = [...grid.children];
    for (let i = 0; i < Math.max(tiles.length, images.length + waiting); i++) {
        const img = images[i];
        if (!img) {
            if (i >= images.length + waiting) tiles[i].remove();
            else if (!tiles[i]) grid.insertAdjacentHTML('beforeend', '<div class="noise-tile"></div>');
        } else if (tiles[i]?.tagName !== 'A') {
            const link = document.createElement('a');
            link.className = 'noise-tile';
            link.href = href;
            link.innerHTML = `<img crossorigin="anonymous" src="${escapeHtml(img.url)}" alt="${escapeHtml(img.title || query)}">`;
            link.firstElementChild.onerror = () => link.remove();
            const noise = tiles[i]?.querySelector('canvas');
            if (noise) link.append(noise); // the points that were waiting become the picture
            if (tiles[i]) tiles[i].replaceWith(link);
            else grid.append(link);
        }
    }
    denoise(grid);
}

// ==========================================
// IMAGE RESULTS
// ==========================================
async function showImageResults(query, page) {
    const resultsMain = document.getElementById('results-main');
    const imagesMain = document.getElementById('images-main');
    if (resultsMain) resultsMain.style.display = 'none';
    if (imagesMain) imagesMain.style.display = 'block';

    document.getElementById('nav-all').classList.remove('active');
    document.getElementById('nav-images').classList.add('active');
    const status = document.getElementById('image-stats');
    const imageResultsEl = document.getElementById('image-results');
    const viewCacheKey = makeCacheKey('images-view', query, page);
    if (!query) {
        status.textContent = t('empty');
        return;
    }

    imageResultsEl.innerHTML = `
        <div class="image-results-grid" id="image-grid">
            ${renderLoadingImageCards(8)}
        </div>
        <div class="load-more-container" id="load-more-container" style="display:none;">
            <button class="load-more-btn" id="load-more-btn">${t('more')}</button>
        </div>
    `;

    const grid = document.getElementById('image-grid');
    denoise(grid);
    const loadMoreContainer = document.getElementById('load-more-container');
    const loadMoreBtn = document.getElementById('load-more-btn');

    // Lightbox state
    let lightboxImages = [];

    function renderImageCard(img, searchQuery, idx) {
        const title = escapeHtml(img.title || searchQuery);
        return `
            <button type="button" class="image-card" data-img-idx="${idx ?? ''}">
                <span class="noise-tile"><img crossorigin="anonymous" src="${escapeHtml(img.url)}" alt="${title}" onerror="this.closest('.image-card').remove()"></span>
                <span class="image-card-title">${title}</span>
            </button>
        `;
    }

    // Inject the single lightbox backdrop into the page (once)
    let lightboxEl = document.getElementById('img-lightbox-backdrop');
    if (!lightboxEl) {
        document.body.insertAdjacentHTML('beforeend', `
            <dialog class="img-lightbox-backdrop" id="img-lightbox-backdrop" aria-labelledby="img-lb-title">
                <button class="img-lightbox-close" id="img-lb-close" aria-label="${t('close')}">&#x2715;</button>
                <button class="img-lightbox-arrow prev" id="img-lb-prev" aria-label="${t('previous')}">&#x2039;</button>
                <div class="img-lightbox-panel" id="img-lb-panel">
                    <div class="img-lightbox-img-wrap">
                        <img id="img-lb-img" alt="">
                    </div>
                    <div class="img-lightbox-info">
                        <div class="img-lightbox-meta">
                            <div class="img-lightbox-title" id="img-lb-title"></div>
                            <div class="img-lightbox-source">${t('pictures')}</div>
                        </div>
                        <div class="img-lightbox-actions">
                            <a class="img-lightbox-btn" id="img-lb-open" href="#" target="_blank" rel="noopener">${t('view')}</a>
                        </div>
                    </div>
                </div>
                <button class="img-lightbox-arrow next" id="img-lb-next" aria-label="${t('next')}">&#x203a;</button>
            </dialog>
        `);
        lightboxEl = document.getElementById('img-lightbox-backdrop');
    }

    let currentLbIdx = 0;

    function openLightbox(idx) {
        currentLbIdx = Math.max(0, Math.min(idx, lightboxImages.length - 1));
        const img = lightboxImages[currentLbIdx];
        if (!img) return;
        Track.send('picture', { search: query, picture: img.url });
        document.getElementById('img-lb-img').src = img.url;
        document.getElementById('img-lb-img').alt = img.title || query;
        document.getElementById('img-lb-title').textContent = img.title || query;
        document.getElementById('img-lb-open').href = img.url;
        document.getElementById('img-lb-prev').disabled = currentLbIdx === 0;
        document.getElementById('img-lb-next').disabled = currentLbIdx === lightboxImages.length - 1;
        if (!lightboxEl.open) {
            lightboxEl.showModal();
            document.getElementById('img-lb-close').focus();
            document.body.style.overflow = 'hidden';
        }
    }

    let opener;
    function closeLightbox() {
        lightboxEl.close();
    }
    lightboxEl.onclose = () => {
        document.body.style.overflow = '';
        opener?.focus({ preventScroll: true });
    };

    document.getElementById('img-lb-close').onclick = closeLightbox;
    document.getElementById('img-lb-prev').onclick = (e) => { e.stopPropagation(); openLightbox(currentLbIdx - 1); };
    document.getElementById('img-lb-next').onclick = (e) => { e.stopPropagation(); openLightbox(currentLbIdx + 1); };
    lightboxEl.onclick = (e) => { if (e.target === lightboxEl) closeLightbox(); };

    lightboxEl.onkeydown = e => {
        if (e.key === 'ArrowLeft') openLightbox(currentLbIdx - 1);
        if (e.key === 'ArrowRight') openLightbox(currentLbIdx + 1);
    };

    // Click delegation on grid
    grid.addEventListener('click', (e) => {
        const card = e.target.closest('.image-card[data-img-idx]');
        if (!card) return;
        const idx = parseInt(card.dataset.imgIdx, 10);
        opener = card;
        if (!isNaN(idx)) openLightbox(idx);
    });

    function renderLoadingImageCards(count) {
        return '<div class="image-card loading-card"><div class="noise-tile"></div></div>'.repeat(count);
    }

    // Keep partial batches visible. A retry may replay previously received URLs.
    let nextPage = page;
    let batchStart = 0;
    async function loadBatch() {
        loadMoreBtn.disabled = true;
        loadMoreBtn.textContent = t('drawing');
        if (!grid.querySelector('.loading-card')) {
            grid.insertAdjacentHTML('beforeend', renderLoadingImageCards(8));
            denoise(grid);
        }
        const skeletons = [...grid.querySelectorAll('.loading-card')];
        const seen = new Set(lightboxImages.map(img => img.url));
        status.textContent = t('drawing');
        let done = false;
        let failure = '';
        try {
            await streamEvents('/api/images/stream', { query, page: nextPage, count: 8 }, (img) => {
                if (img.done) { done = true; return; }
                if (!img.url) throw new Error(img.error || '');
                if (seen.has(img.url)) return;
                seen.add(img.url);
                const card = document.createElement('div');
                card.innerHTML = renderImageCard(img, query, lightboxImages.length);
                lightboxImages.push(img);
                if (lightboxEl.open) document.getElementById('img-lb-next').disabled = false;
                if (!imagePool.includes(img.url)) imagePool.push(img.url);
                const skeleton = skeletons.shift();
                if (skeleton) {
                    const noise = skeleton.querySelector('canvas');
                    if (noise) card.querySelector('.noise-tile').append(noise);
                    skeleton.replaceWith(card.firstElementChild);
                } else {
                    grid.appendChild(card.firstElementChild);
                }
                denoise(grid);
            });
        } catch (err) {
            console.error('Image error:', err);
            if (!(err instanceof TypeError)) failure = err.message;
        }
        skeletons.forEach(el => el.remove());
        if (!done || lightboxImages.length === batchStart) {
            loadMoreContainer.style.display = 'none';
            interrupted(status, lightboxImages.length, 'pictures', failure, loadBatch);
            return;
        }
        batchStart = lightboxImages.length;
        nextPage++;
        writeCache(viewCacheKey, { images: lightboxImages, nextPage });
        showImageCount();
    }

    function showImageCount() {
        status.textContent = `${t('pictures')} · ${lightboxImages.length}`;
        loadMoreContainer.style.display = nextPage <= MAX_PAGE ? 'flex' : 'none';
        loadMoreBtn.textContent = t('more');
        loadMoreBtn.disabled = false;
    }
    loadMoreBtn.onclick = loadBatch;

    // ---- Render from cache ----
    Track.show('images', { search: query });
    const cachedImagesView = readCache(viewCacheKey);
    if (cachedImagesView && Array.isArray(cachedImagesView.images) && cachedImagesView.images.length) {
        Track.send('reopen', { what: 'images', search: query });
        lightboxImages = [...cachedImagesView.images];
        batchStart = lightboxImages.length;
        nextPage = cachedImagesView.nextPage || page + 1;
        grid.innerHTML = lightboxImages.map((img, i) => renderImageCard(img, query, i)).join('');
        denoise(grid);
        showImageCount();
        return;
    }
    await loadBatch();
}

// ==========================================
// PAGINATION
// ==========================================
function updatePagination(activePage) {
    const nav = document.getElementById('pagination');
    const href = page => '/search?' + new URLSearchParams({ q: currentQuery, page });
    const first = Math.min(MAX_PAGE - 4, Math.max(1, activePage - 2));
    let html = '';
    for (let i = first; i < first + 5; i++) {
        html += i === activePage
            ? `<span class="page-current" aria-current="page">${i}</span>`
            : `<a href="${href(i)}" class="page-link">${i}</a>`;
    }
    if (activePage < MAX_PAGE) html += `<a href="${href(activePage + 1)}" class="page-link next-link">${t('next')} →</a>`;
    nav.innerHTML = html;
    nav.hidden = false;
}

// ==========================================
// UTILS
// ==========================================
function escapeHtml(text) {
    return String(text ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
}

// Persistent in-memory set of URLs the user has opened
const visitedUrls = new Set();

// Pool of all image URLs generated this session — reused for page placeholders
const imagePool = [];

/** Stand-in results: unreadable words that hold the place while the real ones are written. */
function renderDrafts(count) {
    const word = () => Array.from({ length: 3 + Math.random() * 7 }, () => 'aeionrstlmcdu'[Math.floor(Math.random() * 13)]).join('');
    const words = (n) => Array.from({ length: n }, word).join(' ');
    return Array.from({ length: count }, (_, i) => `
        <div class="result-item draft" aria-hidden="true">
            <div class="result-url-row">
                <svg class="site-icon" style="background:#4a4a52"></svg>
                <div class="result-site-info">
                    <span class="result-site-name">${word()}</span>
                    <span class="result-url">${word()}${word()}/${word()}</span>
                </div>
            </div>
            <div class="result-title">${words(5 + i % 3)}</div>
            <div class="result-snippet">${words(14 + i * 5 % 9)}</div>
        </div>`).join('');
}

function renderWebResultsHtml(results) {
    return results.map(r => {
        const url = `https://${r.domain || 'example.com'}${r.path || ''}`;
        const safeUrl = escapeHtml(url);
        const safeTitle = escapeHtml(r.title || '');
        const safeSnippet = escapeHtml(r.snippet || '');
        return `
            <div class="result-item"
                 data-result-url="${safeUrl}"
                 data-result-title="${safeTitle}"
                 data-result-snippet="${safeSnippet}">
                <div class="result-url-row">
                    ${siteIcon(url, r.siteName || r.domain)}
                    <div class="result-site-info">
                        <span class="result-site-name">${escapeHtml(r.siteName || r.domain || '')}</span>
                        <span class="result-url">${safeUrl}</span>
                    </div>
                </div>
                <h2 class="result-title"><a class="result-link${visitedUrls.has(url) ? ' visited' : ''}" href="${escapeHtml(sitePath(url))}">${safeTitle}</a></h2>
                <div class="result-snippet">${safeSnippet}</div>
            </div>
        `;
    }).join('');
}

// ==========================================
// PAGE VIEWER — generated sites at their own address
// ==========================================
/** https://tin-toys.com/history → /tin-toys.com/history */
function sitePath(url) {
    return '/' + url.replace(/^https?:\/\//, '').replace(/\/$/, '').split('/').map(encodeURIComponent).join('/');
}

/** The generated site this browser address points to, or null on normal pages. */
function siteFromPath() {
    const path = location.pathname.slice(1);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(path) || /^[^/]+\.html$/.test(path)) return null;
    try { return 'https://' + decodeURIComponent(path); } catch (_err) { return null; }
}

(function setupPageViewer() {
    document.body.insertAdjacentHTML('beforeend', `
        <div class="page-viewer-overlay" id="page-viewer-overlay">
            <div class="pv-frame" id="pv-frame"></div>
            <button class="pv-close" id="pv-close" aria-label="Close this AI generated page"><span id="pv-status">AI generated</span><b aria-hidden="true">&#x2715;</b></button>
        </div>
    `);

    const overlay      = document.getElementById('page-viewer-overlay');
    const frame        = document.getElementById('pv-frame');
    const closeBtn     = document.getElementById('pv-close');
    const statusEl     = document.getElementById('pv-status');

    const genMessages = [
        'Loading…', 'Connecting to server…', 'Fetching content…', 'Retrieving page…', 'Almost there…', 'Hold tight…',
        'One moment…', 'Still loading…', 'Worth the wait…', 'Please wait…', 'On its way…', 'Nearly done…',
    ];
    const resultsTitle = document.title;
    const pageCache = new Map(); // address -> { html, title, images, url, links, site }
    let current = null;          // the page on screen
    let loading = null;          // AbortController of the page being fetched
    let noise = null;            // the diffusion covering the page while it is made
    let timer = null;

    function startProgress(url, title, snippet, site) {
        stopProgress();
        const start = Date.now();
        const status = () => {
            const seconds = Math.floor((Date.now() - start) / 1000);
            statusEl.textContent = genMessages[Math.floor(seconds / 3) % genMessages.length] + (seconds ? ` ${seconds}s` : '');
        };
        status();
        timer = setInterval(status, 1000);

        // The address decides the design, so the real layout is known before any text is written
        const body = 'These words are only here to take up space until the real ones have been written. '.repeat(5);
        const section = { heading: 'Something about this', body, quote: '', has_image: true };
        noise = diffusePage(overlay, buildSite(url, {
            brand: new URL(url).hostname.split('.')[0], tagline: snippet, nav: ['Home', 'About', 'Articles', 'Topics', 'Contact'],
            ...site, // brand and menu, when coming from another page of the same site
            hero: { headline: title || 'A page that is being written', sub: snippet || body.slice(0, 120) },
            sections: [section, section, section, section],
        }));
    }

    function stopProgress() {
        clearInterval(timer);
        statusEl.textContent = 'AI generated';
        noise?.stop();
        noise = null;
    }

    /** Show html in a brand-new frame: reusing one would add steps to the browser's history. */
    function render(html, images = [], onShown) {
        const iframe = document.createElement('iframe');
        iframe.id = 'pv-iframe';
        iframe.className = 'page-viewer-iframe';
        iframe.title = 'AI generated page';
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.srcdoc = html;
        iframe.onload = () => {
            // A picture is used once; slots left over keep their own artwork
            const slots = (html.match(/data-latent-idx=/g) || []).length;
            images.slice(0, slots).forEach((url, idx) => {
                iframe.contentWindow?.postMessage({ type: 'latent-img', idx, url }, '*');
            });
            onShown?.();
        };
        frame.replaceChildren(iframe);
    }

    function showSite(url, title, snippet, site) {
        loading?.abort();
        current = null;
        overlay.classList.add('open');
        document.body.style.overflow = 'hidden';

        Track.show('site', { url });
        if (pageCache.has(url)) {
            Track.send('reopen', { what: 'site', url });
            const page = current = pageCache.get(url);
            stopProgress();
            document.title = page.title;
            render(page.html, page.images);
            return;
        }

        frame.replaceChildren();
        startProgress(url, title, snippet, site);
        const ctrl = loading = new AbortController();
        window.askApi(`${window.API_BASE || ''}/api/page/content?${new URLSearchParams({ url })}`, { signal: ctrl.signal })
            .then(r => r.json())
            .then(result => {
                if (result.error) throw new Error(result.error);
                // Start at a different picture per page, but always the same one for this page
                const images = result.images.length ? result.images : [...imagePool];
                const start = images.length ? result.url.length % images.length : 0;
                const { brand, tagline, nav, footer } = result.content;
                const tab = Object.keys(result.links).find(label => label && result.links[label] === result.url);
                const page = current = {
                    html: buildSite(result.url, { ...result.content, current: tab }).html,
                    title: result.title,
                    url: result.url,
                    links: result.links,
                    site: { brand, tagline, nav, footer },
                    images: [...images.slice(start), ...images.slice(0, start)],
                };
                pageCache.set(url, page);
                document.title = page.title;
                // The noise clears once the page behind it is there; slow fonts don't hold it up for long
                const covering = noise;
                let shown = false;
                const reveal = () => {
                    if (shown || noise !== covering) return;
                    shown = true;
                    clearInterval(timer);
                    statusEl.textContent = 'AI generated';
                    covering.finish(page.html);
                };
                render(page.html, page.images, reveal);
                setTimeout(reveal, 2500);
            })
            .catch(err => {
                if (err.name === 'AbortError') return;
                stopProgress();
                const message = err instanceof TypeError ? 'Could not reach the server. Please try again.' : err.message;
                render(`<body style="font:18px/1.6 system-ui;display:grid;place-content:center;min-height:90vh;padding:24px;text-align:center"><h1>Page not found</h1><p>${escapeHtml(message)}</p></body>`);
            });
    }

    function hideSite() {
        Track.show(isImageMode ? 'images' : 'results', { search: currentQuery });
        loading?.abort();
        stopProgress();
        overlay.classList.remove('open');
        document.body.style.overflow = '';
        document.title = currentQuery ? `${currentQuery} - LatentSearch Search` : resultsTitle;
        frame.replaceChildren();
    }

    /** Back to the results, however many pages were opened since, or to the home page after a shared link. */
    function close() {
        const { depth } = window.history.state || {};
        if (depth) window.history.go(-depth);
        else location.href = '/';
    }

    /** A menu item, button or logo was clicked inside the generated site. */
    function follow(label, newTab) {
        const url = current?.links[label];
        if (!url) return;
        Track.send('tab', { url });
        if (newTab) { window.open(sitePath(url), '_blank', 'noopener'); return; }
        if (url === current.url) { document.getElementById('pv-iframe').contentWindow.postMessage({ type: 'latent-top' }, '*'); return; }
        const { site } = current, { depth } = window.history.state || {};
        window.history.pushState(depth ? { depth: depth + 1 } : {}, '', sitePath(url));
        showSite(url, label || site.brand, site.tagline, site);
    }

    // Browser back and forward
    window.addEventListener('popstate', () => {
        const url = siteFromPath();
        if (url) showSite(url);
        else if (document.getElementById('search-results').children.length) hideSite();
        else location.reload(); // came back to results this page never loaded
    });

    closeBtn.onclick = close;
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && overlay.classList.contains('open')) close(); });
    window.addEventListener('message', e => {
        if (e.source !== document.getElementById('pv-iframe')?.contentWindow) return;
        if (e.data?.type === 'latent-close') close();
        if (e.data?.type === 'latent-open') follow(String(e.data.to), e.data.tab);
    });

    // Clicks on result titles
    document.addEventListener('click', (e) => {
        const title = e.target.closest('.result-link');
        const result = title?.closest('[data-result-url]')?.dataset;
        const url = result?.resultUrl;
        if (!url) return;
        const position = [...document.querySelectorAll('[data-result-url]')].indexOf(title.closest('[data-result-url]'));
        Track.send('click', { url, search: currentQuery, position: (currentPage - 1) * 10 + position + 1 });
        if (e.metaKey || e.ctrlKey || e.shiftKey) return; // a new tab was asked for
        e.preventDefault();
        visitedUrls.add(url);
        title.classList.add('visited');
        window.history.pushState({ depth: 1 }, '', sitePath(url));
        showSite(url, result.resultTitle, result.resultSnippet);
    });

    // Opened from a shared link
    const shared = siteFromPath();
    if (shared) showSite(shared);
})();
