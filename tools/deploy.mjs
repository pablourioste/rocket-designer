/** Publica dist/ en la rama gh-pages, que es la que sirve GitHub Pages. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const url = git('.', 'remote', 'get-url', 'origin'), id = ['user.name', 'user.email'].map(k => git('.', 'config', k)), dir = mkdtempSync(join(tmpdir(), 'rocket-designer-'));
cpSync('dist', dir, { recursive: true }); writeFileSync(join(dir, '.nojekyll'), '');
git(dir, 'init', '-q', '-b', 'gh-pages'); git(dir, 'config', 'user.name', id[0]); git(dir, 'config', 'user.email', id[1]); git(dir, 'config', 'commit.gpgsign', 'false'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'Publica la web');
execFileSync('git', ['push', '-f', url, 'gh-pages'], { cwd: dir, stdio: 'inherit' }); rmSync(dir, { recursive: true, force: true });
