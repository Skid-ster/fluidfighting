import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Validates the browser module graph against the DEPLOYED site layout
// (exactly what the GitHub Pages workflow assembles and what Render serves:
//  public/* at the site root + shared/* under /shared).
// Every static/dynamic import reachable from the entry module must be
// RELATIVE and resolve to an existing file inside the assembled site.
// Root-absolute ('/shared/...') or bare specifiers break GitHub Pages
// project-site subpaths and file:// offline builds, so they hard-fail.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY_SITE_PATH = 'js/main.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-site-'));
try {
  fs.cpSync(path.join(ROOT, 'public'), tmp, { recursive: true });
  fs.cpSync(path.join(ROOT, 'shared'), path.join(tmp, 'shared'), { recursive: true });

  const seen = new Set();
  const queue = [ENTRY_SITE_PATH];
  const problems = [];

  const STATIC_FROM = /from\s*['"]([^'"]+)['"]/g;
  const DYNAMIC_IMPORT = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

  while (queue.length) {
    const modPath = queue.pop();
    if (seen.has(modPath)) continue;
    seen.add(modPath);

    const abs = path.join(tmp, modPath);
    if (!fs.existsSync(abs)) {
      problems.push(`MISSING FILE in deployed site: /${modPath}`);
      continue;
    }
    const src = fs.readFileSync(abs, 'utf8');

    for (const re of [STATIC_FROM, DYNAMIC_IMPORT]) {
      for (const m of src.matchAll(re)) {
        const spec = m[1];
        if (spec.startsWith('/')) {
          problems.push(`/js/${path.basename(modPath)}: root-absolute import '${spec}' breaks GitHub Pages subpath hosting`);
        } else if (/^[a-z]+:\/\//i.test(spec)) {
          problems.push(`/${modPath}: absolute URL import '${spec}'`);
        } else if (!spec.startsWith('.')) {
          problems.push(`/${modPath}: bare package specifier '${spec}' (no bundler on static hosting)`);
        } else {
          const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(modPath), spec));
          if (!fs.existsSync(path.join(tmp, resolved))) {
            problems.push(`/${modPath}: import '${spec}' resolves to missing file '/${resolved}'`);
          } else {
            queue.push(resolved);
          }
        }
      }
    }
  }

  console.log(`Validated ${seen.size} modules reachable from /${ENTRY_SITE_PATH} in assembled site layout`);
  if (problems.length) {
    console.error('MODULE GRAPH PROBLEMS:\n' + problems.join('\n'));
    process.exit(1);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
