/* ==========================================
   LatentSearch — Search Results JS
   Streams generated results from the API
   ========================================== */

let currentPage = 1;
let currentQuery = '';
let isImageMode = false;
let isLucky = false;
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
    const resp = await fetch(`${window.API_BASE || ''}${path}?${new URLSearchParams(params)}`);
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
    currentQuery = params.get('q') || '';
    isImageMode = params.get('tbm') === 'isch';
    isLucky = params.get('lucky') === '1';
    currentPage = parseInt(params.get('page') || '1', 10);

    const searchInput = document.getElementById('results-search-input');
    const clearBtn = document.getElementById('clear-btn');

    // Fill search box
    if (searchInput && currentQuery) {
        searchInput.value = currentQuery;
        if (clearBtn) clearBtn.style.display = 'flex';
    }

    // Update page title
    document.title = currentQuery
        ? `${currentQuery} - LatentSearch ${isImageMode ? 'Images' : 'Search'}`
        : 'LatentSearch';

    if (siteFromPath()) return; // a shared link: the page viewer takes over

    if (isImageMode) {
        showImageResults(currentQuery, currentPage);
    } else {
        showWebResults(currentQuery, currentPage);
    }

    // Setup pagination clicks
    setupPagination();
});

// ==========================================
// SWITCH TO IMAGES
// ==========================================
function switchToImages(e) {
    e.preventDefault();
    const params = new URLSearchParams(window.location.search);
    const query = params.get('q') || '';
    window.location.href = `/search?q=${encodeURIComponent(query)}&tbm=isch`;
}

// ==========================================
// WEB RESULTS
// ==========================================
async function showWebResults(query, page) {
    const resultsMain = document.getElementById('results-main');
    const imagesMain = document.getElementById('images-main');
    if (resultsMain) resultsMain.style.display = 'block';
    if (imagesMain) imagesMain.style.display = 'none';

    // Activate "All" nav
    const navAll = document.getElementById('nav-all');
    const navImages = document.getElementById('nav-images');
    if (navAll) navAll.classList.add('active');
    if (navImages) {
        navImages.classList.remove('active');
        navImages.href = `/search?q=${encodeURIComponent(query)}&tbm=isch`;
        navImages.onclick = null;
    }

    const statsEl = document.getElementById('results-stats');
    const resultsEl = document.getElementById('search-results');
    const highlightsContainerId = 'image-highlights-container';
    const cacheKey = makeCacheKey('web', query, page);

    let highlightsContainer = document.getElementById(highlightsContainerId);
    if (!highlightsContainer && resultsEl && resultsEl.parentElement) {
        highlightsContainer = document.createElement('div');
        highlightsContainer.id = highlightsContainerId;
        resultsEl.parentElement.insertBefore(highlightsContainer, resultsEl);
    }

    if (!query) {
        if (statsEl) statsEl.textContent = '';
        if (highlightsContainer) highlightsContainer.innerHTML = '';
        if (resultsEl) resultsEl.innerHTML = '<p style="color:#70757a;padding:20px 0;">Enter a search query to see results.</p>';
        return;
    }

    const cachedWeb = readCache(cacheKey);
    if (cachedWeb && Array.isArray(cachedWeb.results) && cachedWeb.results.length) {
        if (statsEl) statsEl.textContent = cachedWeb.statsText || '';
        if (resultsEl) {
            resultsEl.innerHTML = renderWebResultsHtml(cachedWeb.results);
        }
        renderImageHighlights(query, highlightsContainer, cachedWeb.imageHighlights || []);
        updatePagination(page);
        if (isLucky) triggerLucky();
        return;
    }

    // Show loading skeleton
    if (highlightsContainer) highlightsContainer.innerHTML = '';
    if (resultsEl) {
        resultsEl.innerHTML = Array(6).fill('').map(() => `
            <div class="result-item">
                <div class="result-url-row">
                    <div class="result-favicon skeleton-shimmer" style="width:28px;height:28px;border-radius:50%;"></div>
                    <div class="result-site-info">
                        <div class="skeleton-text skeleton-shimmer" style="width:120px;height:14px;"></div>
                        <div class="skeleton-text skeleton-shimmer" style="width:200px;height:12px;margin-top:4px;"></div>
                    </div>
                </div>
                <div class="skeleton-text skeleton-shimmer" style="width:80%;height:20px;margin:8px 0 4px;"></div>
                <div class="skeleton-text skeleton-shimmer" style="width:100%;height:14px;margin:4px 0;"></div>
                <div class="skeleton-text skeleton-shimmer" style="width:90%;height:14px;"></div>
            </div>
        `).join('');
    }

    // Loading status ticker
    const loadingMessages = [
        'Searching the depths of the internet…',
        'Consulting extremely reliable sources…',
        'Cross-referencing with the literature…',
        'Retrieving information from the web…',
        'Sifting through billions of pages…',
        'Finding the most relevant results…',
        'Indexing real human-written content…',
        'Scanning for authoritative sources…',
        'Compiling results from across the web…',
        'Verifying facts with trusted sources…',
        'Searching… this might take a moment…',
        'Still searching, please hold…',
        'Results are on their way…',
        'Almost there, we promise…',
        'Worth the wait, probably…',
    ];
    let msgIndex = 0;
    const startTime = performance.now();
    const updateStatus = () => {
        const secs = Math.floor((performance.now() - startTime) / 1000);
        const mins = Math.floor(secs / 60);
        const s = secs % 60;
        const timeStr = mins > 0 ? `${mins}m ${s}s` : `${s}s`;
        if (statsEl) statsEl.innerHTML =
            `<span class="loading-status-msg">${loadingMessages[msgIndex % loadingMessages.length]}</span>` +
            `<span class="loading-status-timer">${timeStr}</span>`;
        msgIndex++;
    };
    updateStatus();
    const loadingInterval = setInterval(updateStatus, 3000);

    const results = [];
    const imageHighlights = [];
    let textDone = false;
    let statsText = '';

    const showError = (message) => {
        if (resultsEl) resultsEl.innerHTML = `<p style="color:#ea4335;padding:20px 0;">${escapeHtml(message)}</p>`;
    };

    try {
        await streamEvents('/api/search/stream', { query, page }, ({ type, data }) => {
            if (type === 'result') {
                if (!results.length && resultsEl) resultsEl.innerHTML = '';
                results.push(data);
                if (resultsEl) resultsEl.insertAdjacentHTML('beforeend', renderWebResultsHtml([data]));
                if (results.length === 1 && isLucky) triggerLucky();
            } else if (type === 'text_done') {
                textDone = true;
                clearInterval(loadingInterval);
                const elapsed = ((performance.now() - startTime) / 1000).toFixed(2);
                const resultCount = (Math.floor(Math.random() * 900) + 100) * 1000000;
                statsText = `About ${resultCount.toLocaleString()} results (${elapsed} seconds)`;
                if (statsEl) statsEl.textContent = statsText;
                updatePagination(page);
            } else if (type === 'image') {
                imageHighlights.push(data);
                renderImageHighlights(query, highlightsContainer, imageHighlights);
            } else if (type === 'error') {
                throw new Error(data);
            }
        });
        if (textDone && results.length) {
            writeCache(cacheKey, { results, imageHighlights, statsText });
        }
    } catch (err) {
        console.error('Search error:', err);
        // Keep whatever already arrived; only show the error on an empty page
        if (!results.length) {
            showError(err instanceof TypeError ? 'Could not reach the search server. Please try again.' : err.message);
        }
    } finally {
        clearInterval(loadingInterval);
        if (!textDone && statsEl) statsEl.textContent = '';
    }
}

function renderImageHighlights(query, containerEl, images) {
    if (!containerEl) return;
    if (!Array.isArray(images) || !images.length) {
        containerEl.innerHTML = '';
        return;
    }
    // Feed pool
    images.forEach(img => { if (img.url && !imagePool.includes(img.url)) imagePool.push(img.url); });

    containerEl.innerHTML = `
        <div class="image-highlights-card">
            <div class="image-highlights-header">
                <div class="image-highlights-title">Images</div>
                <a class="image-highlights-link" href="/search?q=${encodeURIComponent(query)}&tbm=isch">More images</a>
            </div>
            <div class="image-highlights-grid">
                ${images.slice(0, 3).map(img => `
                    <a class="image-highlights-item" href="/search?q=${encodeURIComponent(query)}&tbm=isch">
                        <img class="image-highlights-thumb" src="${escapeHtml(img.url)}" alt="${escapeHtml(img.title || query)}" loading="lazy"
                             onerror="this.style.background='#f1f3f4';this.alt='Failed to load';">
                    </a>
                `).join('')}
            </div>
        </div>
    `;
}

// ==========================================
// IMAGE RESULTS
// ==========================================
async function showImageResults(query, page) {
    const resultsMain = document.getElementById('results-main');
    const imagesMain = document.getElementById('images-main');
    if (resultsMain) resultsMain.style.display = 'none';
    if (imagesMain) imagesMain.style.display = 'block';

    // Activate "Images" nav
    const navAll = document.getElementById('nav-all');
    const navImages = document.getElementById('nav-images');
    if (navAll) {
        navAll.classList.remove('active');
        navAll.href = `/search?q=${encodeURIComponent(query)}`;
    }
    if (navImages) {
        navImages.classList.add('active');
        navImages.onclick = null;
    }

    document.title = query ? `${query} - LatentSearch Images` : 'LatentSearch Images';

    const imageResultsEl = document.getElementById('image-results');
    const viewCacheKey = makeCacheKey('images-view', query, page);
    if (!query) {
        imageResultsEl.innerHTML = '<p style="color:#70757a;padding:20px 0;">Enter a search query to see image results.</p>';
        return;
    }

    // Filter chips + loading skeletons
    const filters = ['All', 'Large', 'Medium', 'HD', 'Artistic', 'Photo', 'Illustration', 'Recent'];

    imageResultsEl.innerHTML = `
        <div class="image-filters">
            ${filters.map((f, i) => `<button class="filter-chip${i === 0 ? ' active' : ''}">${f}</button>`).join('')}
        </div>
        <div class="image-results-grid" id="image-grid">
            ${Array(8).fill('').map(() => `
                <div class="image-card loading-card">
                    <div class="image-thumb skeleton-shimmer"></div>
                    <div class="image-card-info">
                        <div class="skeleton-text skeleton-shimmer"></div>
                        <div class="skeleton-text short skeleton-shimmer"></div>
                    </div>
                </div>
            `).join('')}
        </div>
        <div class="load-more-container" id="load-more-container" style="display:none;">
            <button class="load-more-btn" id="load-more-btn">Show more results</button>
        </div>
    `;

    // Setup filter chips
    document.querySelectorAll('.filter-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
        });
    });

    const grid = document.getElementById('image-grid');
    const loadMoreContainer = document.getElementById('load-more-container');
    const loadMoreBtn = document.getElementById('load-more-btn');

    // Lightbox state
    let lightboxImages = [];

    function renderImageCard(img, searchQuery, idx) {
        return `
            <div class="image-card" data-img-idx="${idx ?? ''}">
                <img class="image-thumb" src="${escapeHtml(img.url)}" alt="${escapeHtml(img.title || searchQuery)}" loading="lazy"
                     onerror="this.style.background='#f1f3f4';this.alt='Failed to load';">
                <div class="image-card-info">
                    <div class="image-card-title">${escapeHtml(img.title || searchQuery)}</div>
                    <div class="image-card-source">
                        <div class="image-card-source-icon"></div>
                        AI Generated
                    </div>
                </div>
            </div>
        `;
    }

    // Inject the single lightbox backdrop into the page (once)
    let lightboxEl = document.getElementById('img-lightbox-backdrop');
    if (!lightboxEl) {
        document.body.insertAdjacentHTML('beforeend', `
            <div class="img-lightbox-backdrop" id="img-lightbox-backdrop" role="dialog" aria-modal="true">
                <button class="img-lightbox-close" id="img-lb-close" aria-label="Close">&#x2715;</button>
                <button class="img-lightbox-arrow prev" id="img-lb-prev" aria-label="Previous">&#x2039;</button>
                <div class="img-lightbox-panel" id="img-lb-panel">
                    <div class="img-lightbox-img-wrap">
                        <img id="img-lb-img" src="" alt="">
                    </div>
                    <div class="img-lightbox-info">
                        <div class="img-lightbox-meta">
                            <div class="img-lightbox-title" id="img-lb-title"></div>
                            <div class="img-lightbox-source">AI Generated &middot; LatentSearch</div>
                        </div>
                        <div class="img-lightbox-actions">
                            <a class="img-lightbox-btn" id="img-lb-open" href="#" target="_blank" rel="noopener">View image</a>
                        </div>
                    </div>
                </div>
                <button class="img-lightbox-arrow next" id="img-lb-next" aria-label="Next">&#x203a;</button>
            </div>
        `);
        lightboxEl = document.getElementById('img-lightbox-backdrop');
    }

    let currentLbIdx = 0;

    function openLightbox(idx) {
        currentLbIdx = Math.max(0, Math.min(idx, lightboxImages.length - 1));
        const img = lightboxImages[currentLbIdx];
        if (!img) return;
        document.getElementById('img-lb-img').src = img.url;
        document.getElementById('img-lb-img').alt = img.title || query;
        document.getElementById('img-lb-title').textContent = img.title || query;
        document.getElementById('img-lb-open').href = img.url;
        lightboxEl.classList.add('open');
        document.body.style.overflow = 'hidden';
    }

    function closeLightbox() {
        lightboxEl.classList.remove('open');
        document.body.style.overflow = '';
    }

    document.getElementById('img-lb-close').onclick = closeLightbox;
    document.getElementById('img-lb-prev').onclick = (e) => { e.stopPropagation(); openLightbox(currentLbIdx - 1); };
    document.getElementById('img-lb-next').onclick = (e) => { e.stopPropagation(); openLightbox(currentLbIdx + 1); };
    lightboxEl.onclick = (e) => { if (e.target === lightboxEl) closeLightbox(); };

    const _kHandler = (e) => {
        if (!lightboxEl.classList.contains('open')) return;
        if (e.key === 'Escape') closeLightbox();
        if (e.key === 'ArrowLeft') openLightbox(currentLbIdx - 1);
        if (e.key === 'ArrowRight') openLightbox(currentLbIdx + 1);
    };
    document.removeEventListener('keydown', window.__lbKeyHandler);
    window.__lbKeyHandler = _kHandler;
    document.addEventListener('keydown', _kHandler);

    // Click delegation on grid
    grid.addEventListener('click', (e) => {
        const card = e.target.closest('.image-card[data-img-idx]');
        if (!card) return;
        const idx = parseInt(card.dataset.imgIdx, 10);
        if (!isNaN(idx)) openLightbox(idx);
    });

    function renderLoadingImageCards(count) {
        return Array(count).fill('').map(() => `
            <div class="image-card loading-card">
                <div class="image-thumb skeleton-shimmer"></div>
                <div class="image-card-info">
                    <div class="skeleton-text skeleton-shimmer"></div>
                    <div class="skeleton-text short skeleton-shimmer"></div>
                </div>
            </div>
        `).join('');
    }

    /**
     * Request images and swap each one in for a skeleton card as it arrives.
     * @param {number} streamPage - which page to request
     * @param {number} streamCount - how many images
     * @param {Element[]} skeletonEls - skeleton cards to replace in order
     * @returns {Promise<object[]>} the images that arrived
     */
    async function streamImages(streamPage, streamCount, skeletonEls) {
        const images = [];
        try {
            await streamEvents('/api/images/stream', { query, page: streamPage, count: streamCount }, (img) => {
                if (img.done) return;
                const card = document.createElement('div');
                card.innerHTML = renderImageCard(img, query, lightboxImages.length);
                lightboxImages.push(img);
                if (!imagePool.includes(img.url)) imagePool.push(img.url);
                if (images.length < skeletonEls.length) {
                    skeletonEls[images.length].replaceWith(card.firstElementChild);
                } else {
                    grid.appendChild(card.firstElementChild);
                }
                images.push(img);
            });
        } catch (err) {
            console.error('Image error:', err);
            if (!lightboxImages.length) {
                grid.innerHTML = `<p style="color:#ea4335;padding:20px 0;">${escapeHtml(err.message)}</p>`;
            }
        }
        skeletonEls.slice(images.length).forEach(el => el.remove());
        return images;
    }

    function setupLoadMore(nextStartPage, currentImages) {
        if (!loadMoreContainer || !loadMoreBtn) return;
        loadMoreContainer.style.display = 'flex';

        let nextPage = nextStartPage;
        let allImages = Array.isArray(currentImages) ? [...currentImages] : [];

        loadMoreBtn.onclick = async () => {
            loadMoreBtn.textContent = 'Loading...';
            loadMoreBtn.disabled = true;

            const wrapper = document.createElement('div');
            wrapper.innerHTML = renderLoadingImageCards(8);
            const skeletonEls = Array.from(wrapper.children);
            skeletonEls.forEach(el => grid.appendChild(el));

            const newImages = await streamImages(nextPage, 8, skeletonEls);
            if (newImages.length) {
                nextPage++;
                allImages = allImages.concat(newImages);
                writeCache(viewCacheKey, { images: allImages, nextPage });
            }
            loadMoreBtn.textContent = newImages.length ? 'Show more results' : 'No more results';
            loadMoreBtn.disabled = false;
        };
    }

    // ---- Render from cache ----
    const cachedImagesView = readCache(viewCacheKey);
    if (cachedImagesView && Array.isArray(cachedImagesView.images) && cachedImagesView.images.length) {
        lightboxImages = [...cachedImagesView.images];
        grid.innerHTML = lightboxImages.map((img, i) => renderImageCard(img, query, i)).join('');
        setupLoadMore(cachedImagesView.nextPage || page + 1, cachedImagesView.images);
        return;
    }

    // ---- Fresh load: show skeletons, then stream ----
    const images = await streamImages(page, 8, Array.from(grid.querySelectorAll('.loading-card')));
    if (!images.length) {
        if (!grid.children.length) {
            grid.innerHTML = '<p style="color:#ea4335;padding:20px 0;">No images could be generated. Please try again later.</p>';
        }
        return;
    }
    writeCache(viewCacheKey, { images, nextPage: page + 1 });
    setupLoadMore(page + 1, images);
}

// ==========================================
// PAGINATION
// ==========================================
function setupPagination() {
    document.querySelectorAll('.page-link').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const pageNum = link.textContent.trim();
            if (pageNum === 'Next >') {
                navigateToPage(currentPage + 1);
            } else {
                navigateToPage(parseInt(pageNum, 10));
            }
        });
    });
}

function navigateToPage(page) {
    let url = `/search?q=${encodeURIComponent(currentQuery)}&page=${page}`;
    if (isImageMode) url += '&tbm=isch';
    window.location.href = url;
}

function updatePagination(activePage) {
    const paginationLinks = document.querySelector('.pagination-links');
    if (!paginationLinks) return;

    let html = '';
    for (let i = 1; i <= 10; i++) {
        if (i === activePage) {
            html += `<span class="page-current">${i}</span>`;
        } else {
            html += `<a href="#" class="page-link" onclick="navigateToPage(${i});return false;">${i}</a>`;
        }
    }
    html += `<a href="#" class="page-link next-link" onclick="navigateToPage(${activePage + 1});return false;">Next &gt;</a>`;
    paginationLinks.innerHTML = html;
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
                    <div class="result-favicon">${escapeHtml(r.favicon || '🌐')}</div>
                    <div class="result-site-info">
                        <span class="result-site-name">${escapeHtml(r.siteName || r.domain || '')}</span>
                        <span class="result-url">${safeUrl}</span>
                    </div>
                </div>
                <div class="result-title result-link${visitedUrls.has(url) ? ' visited' : ''}">${safeTitle}</div>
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
            <div class="pv-progress-bar" id="pv-progress"><div class="pv-progress-fill" id="pv-progress-fill"></div></div>
            <div class="pv-gen-overlay" id="pv-gen-overlay">
                <div class="pv-gen-msg" id="pv-gen-msg">Loading…</div>
                <div class="pv-gen-timer" id="pv-gen-timer"></div>
            </div>
            <div class="pv-frame" id="pv-frame"></div>
            <button class="pv-close" id="pv-close" aria-label="AI generated page. Close"><span>AI generated</span><b aria-hidden="true">&#x2715;</b></button>
        </div>
    `);

    const overlay      = document.getElementById('page-viewer-overlay');
    const frame        = document.getElementById('pv-frame');
    const closeBtn     = document.getElementById('pv-close');
    const progressBar  = document.getElementById('pv-progress');
    const progressFill = document.getElementById('pv-progress-fill');
    const genOverlay   = document.getElementById('pv-gen-overlay');
    const genMsgEl     = document.getElementById('pv-gen-msg');
    const genTimerEl   = document.getElementById('pv-gen-timer');

    const genMessages = [
        'Loading…', 'Connecting to server…', 'Fetching content…', 'Retrieving page…', 'Almost there…', 'Hold tight…',
        'One moment…', 'Still loading…', 'Worth the wait…', 'Please wait…', 'On its way…', 'Nearly done…',
    ];
    const resultsTitle = document.title;
    const pageCache = new Map(); // address -> { html, title, images }
    let loading = null;          // AbortController of the page being fetched
    let timers = [];

    function startProgress() {
        stopProgress();
        const startTime = Date.now();
        let msgIndex = 0;
        genMsgEl.textContent = genMessages[0];
        genTimerEl.textContent = '';
        genOverlay.classList.add('visible');
        progressBar.style.display = 'block';
        progressFill.style.transition = 'none';
        progressFill.style.width = '0%';
        requestAnimationFrame(() => {
            progressFill.style.transition = 'width 20s cubic-bezier(0.05,0.3,0.5,1)';
            progressFill.style.width = '85%';
        });
        timers = [
            setInterval(() => { genMsgEl.textContent = genMessages[++msgIndex % genMessages.length]; }, 3000),
            setInterval(() => { genTimerEl.textContent = Math.floor((Date.now() - startTime) / 1000) + 's'; }, 1000),
        ];
    }

    function stopProgress() {
        timers.forEach(clearInterval);
        timers = [];
        genOverlay.classList.remove('visible');
        progressBar.style.display = 'none';
    }

    /** Show html in a brand-new frame: reusing one would add steps to the browser's history. */
    function render(html, images = []) {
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
        };
        frame.replaceChildren(iframe);
    }

    function showSite(url) {
        loading?.abort();
        overlay.classList.add('open');
        document.body.style.overflow = 'hidden';

        const show = page => {
            stopProgress();
            document.title = page.title;
            render(page.html, page.images);
        };
        if (pageCache.has(url)) return show(pageCache.get(url));

        frame.replaceChildren();
        startProgress();
        const ctrl = loading = new AbortController();
        fetch(`${window.API_BASE || ''}/api/page/content?${new URLSearchParams({ url })}`, { signal: ctrl.signal })
            .then(r => r.json())
            .then(result => {
                if (result.error) throw new Error(result.error);
                // Start at a different picture per page, but always the same one for this page
                const images = result.images.length ? result.images : [...imagePool];
                const start = images.length ? result.url.length % images.length : 0;
                const page = {
                    html: buildSite(result.url, result.content).html,
                    title: result.title,
                    images: [...images.slice(start), ...images.slice(0, start)],
                };
                pageCache.set(url, page);
                show(page);
            })
            .catch(err => {
                if (err.name === 'AbortError') return;
                stopProgress();
                const message = err instanceof TypeError ? 'Could not reach the server. Please try again.' : err.message;
                render(`<body style="font:18px/1.6 system-ui;display:grid;place-content:center;min-height:90vh;padding:24px;text-align:center"><h1>Page not found</h1><p>${escapeHtml(message)}</p></body>`);
            });
    }

    function hideSite() {
        loading?.abort();
        stopProgress();
        overlay.classList.remove('open');
        document.body.style.overflow = '';
        document.title = currentQuery ? `${currentQuery} - LatentSearch Search` : resultsTitle;
        frame.replaceChildren();
    }

    /** Back to the results when they are one step behind, otherwise to the home page. */
    function close() {
        if (window.history.state?.fromResults) window.history.back();
        else location.href = '/';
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
        if (e.data?.type === 'latent-close' && e.source === document.getElementById('pv-iframe')?.contentWindow) close();
    });

    // Clicks on result titles
    document.addEventListener('click', (e) => {
        const title = e.target.closest('.result-link');
        const url = title?.closest('[data-result-url]')?.dataset.resultUrl;
        if (!url) return;
        e.preventDefault();
        visitedUrls.add(url);
        title.classList.add('visited');
        window.history.pushState({ fromResults: true }, '', sitePath(url));
        showSite(url);
    });

    // Opened from a shared link
    const shared = siteFromPath();
    if (shared) showSite(shared);
})();
