import { build } from 'esbuild'; import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'; import { createHash } from 'node:crypto';
rmSync('dist', { recursive: true, force: true }); mkdirSync('dist', { recursive: true });
const o = { bundle: true, format: 'iife', target: 'es2022', charset: 'utf8', logLevel: 'warning', minifySyntax: true, minifyWhitespace: true, loader: { '.txt': 'text' } };
await build({ ...o, entryPoints: ['web/src/app.js'], outfile: 'dist/app.js' }); await build({ ...o, entryPoints: ['web/worker.ts'], outfile: 'dist/worker.js' });
copyFileSync('src/data/motors.json', 'dist/motors.json'); copyFileSync('AVISOS.txt', 'dist/AVISOS.txt'); for (const f of ['index.html', 'icono.svg', 'portada.png', 'archivo.woff2', 'icono-192.png', 'icono-512.png', 'app.webmanifest']) if (existsSync('web/' + f)) copyFileSync('web/' + f, 'dist/' + f);
/* El número de versión del modo sin conexión cambia solo si cambia algún archivo. */
const h = createHash('sha256'); for (const f of ['index.html', 'app.js', 'worker.js', 'motors.json']) h.update(readFileSync('dist/' + f)); writeFileSync('dist/sw.js', readFileSync('web/sw.js', 'utf8').replace('__VERSION__', h.digest('hex').slice(0, 12)));
