/* ==========================================
   LatentSearch — text pages (about, privacy)
   The page sharpens out of noise in one sweep from top to bottom, and further down as you scroll.
   The effect itself is in js/denoise.js. Without WebGL or with reduced motion the page is simply there.
   ========================================== */
(function () {
    const main = document.querySelector('main');
    if (!window.appear || !window.IntersectionObserver || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const SWEEP = 750; // ms to get from the top of the screen to the bottom
    const blocks = [...main.children].flatMap(block => {
        const picture = block.querySelector('.noise-tile');
        return picture ? [picture, picture.nextElementSibling] : [block];
    });
    for (const block of blocks) {
        // Loose text can't be hidden by itself, so it gets an element around it
        if ([...block.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.data.trim())) {
            const text = document.createElement('span');
            text.append(...block.childNodes);
            block.append(text);
        }
        block.classList.add('arriving', 'waiting');
    }

    const watcher = new IntersectionObserver(entries => {
        const seen = entries.filter(entry => entry.isIntersecting);
        const top = Math.min(...seen.map(entry => entry.boundingClientRect.top));
        for (const { target, boundingClientRect: at } of seen) {
            watcher.unobserve(target);
            window.appear(target, {
                delay: Math.max(at.top - top, 0) / innerHeight * SWEEP,
                duration: 650 + Math.min(at.height / innerHeight, 1) * SWEEP,
            });
            target.classList.remove('waiting');
        }
    });

    // The points copy the letters and the picture, so those have to be there first
    const ready = [document.fonts.ready, ...[...main.querySelectorAll('img')].map(image => image.decode().catch(() => {}))];
    Promise.race([Promise.all(ready), new Promise(done => setTimeout(done, 1200))])
        .then(() => blocks.forEach(block => watcher.observe(block)));
})();
