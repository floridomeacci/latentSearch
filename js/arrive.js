/* ==========================================
   LatentSearch — text pages (about, privacy)
   Every heading, paragraph and picture forms out of noise when it scrolls into view.
   The effect itself is in js/denoise.js. Without WebGL or with reduced motion the page is simply there.
   ========================================== */
(function () {
    const main = document.querySelector('main');
    if (!window.form || !window.IntersectionObserver || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const blocks = [...main.children].map(block => block.querySelector('.noise-tile + span') || block);
    for (const block of blocks) {
        // Loose text can't be hidden by itself, so it gets an element around it
        if ([...block.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.data.trim())) {
            const text = document.createElement('span');
            text.append(...block.childNodes);
            block.append(text);
        }
        block.classList.add('arriving');
    }

    const watcher = new IntersectionObserver(entries => {
        entries.filter(entry => entry.isIntersecting).forEach(({ target }, i) => {
            watcher.unobserve(target);
            window.form(target, { delay: 180 + i * 110 });
            target.classList.remove('waiting');
        });
    }, { rootMargin: '0px 0px -6% 0px' });

    blocks.forEach(block => block.classList.add('waiting'));
    window.denoise(main);
    // The points copy the letters, so the real fonts have to be there first
    Promise.race([document.fonts.ready, new Promise(done => setTimeout(done, 1200))])
        .then(() => blocks.forEach(block => watcher.observe(block)));
})();
