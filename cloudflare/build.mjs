import { cpSync, mkdirSync, rmSync } from 'node:fs';

// Publish only the frontend. The project root also contains private API data.
const output = new URL('../.cloudflare-public/', import.meta.url);
rmSync(output, { recursive: true, force: true });
mkdirSync(output);
for (const path of [
    'index.html', 'search.html', 'images.html', 'privacy.html',
    'about.html', 'robots.txt', 'sitemap.xml', 'googlee214b0468903b59d.html',
    'favicon.ico', 'favicon.svg', 'og-image.png', 'og-image.svg', 'css', 'js', 'assets',
]) {
    cpSync(new URL('../' + path, import.meta.url), new URL(path, output), { recursive: true });
}
