// Builds bot-nation.html (single file, works offline from disk) and docs/ (PWA for GitHub Pages).
const fs = require('fs'), path = require('path');
const r = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const tpl = r('src/template.html'), css = r('src/style.css'), sim = r('src/sim.js'), app = r('src/app.js');
const fill = (pwa) => tpl.replace('<!--PWA-->', pwa).replace('/*CSS*/', () => css).replace('/*SIM*/', () => sim).replace('/*APP*/', () => app);
fs.writeFileSync(path.join(__dirname, 'bot-nation.html'), fill(''));
const pwa = '<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="icon-192.png">';
const reg = `<script>if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js');</script>`;
fs.mkdirSync(path.join(__dirname, 'docs'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'docs/index.html'), fill(pwa).replace('</body>', reg + '\n</body>'));
console.log('built', fs.statSync(path.join(__dirname, 'bot-nation.html')).size, 'bytes');
