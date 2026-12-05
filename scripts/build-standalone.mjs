import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const MODULES = [
  'shared/constants.js',
  'shared/fluidSolver.js',
  'shared/campaign.js',
  'shared/ai.js',
  'shared/simulation.js',
  'public/js/audio.js',
  'public/js/input.js',
  'public/js/renderer.js',
  'public/js/netClient.js',
  'public/js/main.js'
];

function resolveModId(fromId, spec) {
  if (spec.startsWith('/shared/')) return spec.slice(1);
  if (spec.startsWith('/js/')) return `public/${spec.slice(1)}`;
  const dir = path.posix.dirname(fromId);
  return path.posix.normalize(path.posix.join(dir, spec));
}

function transformModule(modId, source) {
  const exportedNames = [];

  // Transform multi-line and single-line named imports: import { A, B } from 'path';
  let code = source.replace(
    /import\s*\{([\s\S]*?)\}\s*from\s*['"]([^'"]+)['"];?/g,
    (_m, names, spec) => {
      const target = resolveModId(modId, spec);
      const cleanNames = names.replace(/\s+as\s+/g, ': ').trim();
      return `const { ${cleanNames} } = __req('${target}');`;
    }
  );

  // Transform export declarations and record exported symbols
  code = code.replace(/^export\s+(const|let|var|class|function)\s+([A-Za-z0-9_$]+)/gm, (_m, kind, name) => {
    exportedNames.push(name);
    return `${kind} ${name}`;
  });

  const exportFooter = exportedNames.map((n) => `exports.${n} = ${n};`).join('\n');
  return `__define('${modId}', function(exports, __req) {\n${code}\n${exportFooter}\n});`;
}

export function buildStandaloneHtml() {
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'public/styles.css'), 'utf8');

  const bundledModules = MODULES.map((id) => {
    const src = fs.readFileSync(path.join(ROOT, id), 'utf8');
    return transformModule(id, src);
  }).join('\n\n');

  const runtimeJs = `(function() {
  const __mods = {};
  function __define(id, fn) { __mods[id] = { fn, exports: null }; }
  function __req(id) {
    const m = __mods[id];
    if (!m) throw new Error('Missing bundled module: ' + id);
    if (!m.exports) {
      m.exports = {};
      m.fn(m.exports, __req);
    }
    return m.exports;
  }
${bundledModules}
  __req('public/js/main.js');
})();`;

  // Validate syntax cleanly before emitting
  new Function(runtimeJs);

  const safeCss = css.replace(/<\/style>/gi, '<\\/style>');
  const safeJs = runtimeJs.replace(/<\/script>/gi, '<\\/script>');

  const outputHtml = html
    .replace(/<link\s+rel="stylesheet"\s+href="\.?\/styles\.css"\s*\/?>/i, () => `<style>\n${safeCss}\n</style>`)
    .replace(/<script\s+type="module"\s+src="\.?\/js\/main\.js"\s*><\/script>/i, () => `<script>\n${safeJs}\n</script>`);

  const outDir = path.join(ROOT, 'downloads');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'fluidfighting-offline.html');
  fs.writeFileSync(outPath, outputHtml, 'utf8');
  return { outPath, sizeBytes: Buffer.byteLength(outputHtml, 'utf8') };
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirect) {
  const { outPath, sizeBytes } = buildStandaloneHtml();
  console.log(`Built standalone offline HTML: ${outPath} (${(sizeBytes / 1024).toFixed(1)} KB)`);
}
