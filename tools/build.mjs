import { build } from 'esbuild'; import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true }); mkdirSync('dist', { recursive: true });
const o = { bundle: true, format: 'iife', target: 'es2022', charset: 'utf8', logLevel: 'warning', minifySyntax: true, minifyWhitespace: true, loader: { '.txt': 'text' } };
await build({ ...o, entryPoints: ['web/src/app.js'], outfile: 'dist/app.js' }); await build({ ...o, entryPoints: ['web/worker.ts'], outfile: 'dist/worker.js' });
copyFileSync('src/data/motors.json', 'dist/motors.json'); copyFileSync('AVISOS.txt', 'dist/AVISOS.txt'); for (const f of ['index.html', 'icono.svg', 'portada.png', 'archivo.woff2']) if (existsSync('web/' + f)) copyFileSync('web/' + f, 'dist/' + f);
