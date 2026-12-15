// Consumer smoke test: pack every publishable package, install the tarballs into an empty
// temp project (exactly what a user gets from npm), and exercise ESM, CJS and the CLI.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gi-smoke-'));
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) =>
      !k.startsWith('npm_package_') &&
      !k.startsWith('npm_lifecycle_') &&
      k !== 'npm_command' &&
      k !== 'npm_config_local_prefix' &&
      k !== 'npm_config_workspace' &&
      k !== 'npm_config_workspaces',
  ),
);
const run = (cmd, cwd = tmp) =>
  execSync(cmd, { cwd, env: cleanEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const names = ['parser', 'analyzer', 'renderer', 'cli'];

console.log(`[smoke] workdir ${tmp}`);
const packBase = path.join(tmp, 'tarballs');
fs.mkdirSync(packBase, { recursive: true });
const tarballs = names.map((n) => {
  const pkgPackDir = path.join(packBase, n);
  fs.mkdirSync(pkgPackDir, { recursive: true });
  const out = run(
    'npm pack --workspaces=false --json --pack-destination ' + JSON.stringify(pkgPackDir),
    path.join(root, 'packages', n),
  );
  let filename;
  try {
    const parsed = JSON.parse(out);
    filename = Array.isArray(parsed) ? parsed[0]?.filename : parsed?.filename;
  } catch {
    // Fall back to reading the generated .tgz directly from pkgPackDir
  }
  if (!filename) {
    filename = fs.readdirSync(pkgPackDir).find((f) => f.endsWith('.tgz'));
  }
  if (!filename) {
    throw new Error(`npm pack did not produce a .tgz for packages/${n}. Output:\n${out}`);
  }
  return path.join(pkgPackDir, filename);
});

fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'smoke', private: true, type: 'module' }));
run(`npm install --no-audit --no-fund ${tarballs.map((t) => JSON.stringify(t)).join(' ')}`);

const md = '# Smoke Tool\nA tiny check.\n\n## Features\n- One\n- Two\n- Three\n';
fs.writeFileSync(path.join(tmp, 'README.md'), md);

fs.writeFileSync(path.join(tmp, 't.mjs'), `
import { parseMD } from '@gitinfographics/parser';
import { buildRuleSpec } from '@gitinfographics/analyzer';
import { renderSVG } from '@gitinfographics/renderer';
const svg = renderSVG(buildRuleSpec(parseMD(${JSON.stringify(md)}), null), 'scandi-minimal', { layout: 'desktop' });
if (!svg.startsWith('<svg') || !svg.includes('Smoke Tool')) throw new Error('ESM render failed');
console.log('ESM ok');
`);
fs.writeFileSync(path.join(tmp, 't.cjs'), `
const { parseMD } = require('@gitinfographics/parser');
const { buildRuleSpec } = require('@gitinfographics/analyzer');
const { renderSVG } = require('@gitinfographics/renderer');
const svg = renderSVG(buildRuleSpec(parseMD(${JSON.stringify(md)}), null), 'scandi-minimal', { layout: 'desktop' });
if (!svg.startsWith('<svg') || !svg.includes('Smoke Tool')) throw new Error('CJS render failed');
console.log('CJS ok');
`);
console.log('[smoke]', run('node t.mjs').trim());
console.log('[smoke]', run('node t.cjs').trim());

const bin = path.join(tmp, 'node_modules', '.bin', 'gitinfographics');
console.log('[smoke]', run(`${bin} --version`).trim());
run(`${bin} generate --input README.md --output out.svg`);
const svg = fs.readFileSync(path.join(tmp, 'out.svg'), 'utf8');
if (!svg.includes('Smoke Tool')) throw new Error('CLI SVG output wrong');
run(`${bin} generate --input README.md --output out.png --scale 1`);
const png = fs.readFileSync(path.join(tmp, 'out.png'));
if (png.subarray(1, 4).toString() !== 'PNG') throw new Error('CLI PNG output wrong');
console.log(`[smoke] CLI svg (${svg.length} B) and png (${png.length} B) ok`);
// Documented short flags must work too (regression: -i/-o were parsed as booleans and crashed).
run(`${bin} generate -i README.md -o short.svg -f svg`);
if (fs.readFileSync(path.join(tmp, 'short.svg'), 'utf8') !== svg) throw new Error('short flags produced different output');
console.log('[smoke] CLI short flags (-i -o -f) ok');

// ---- TypeScript consumers: the published .d.ts must resolve under every module setting ----
// (Regression: per-file declarations with extensionless imports broke node16/nodenext users, whose
// imports silently became `any` or failed with "no exported member".)
const tsc = path.join(root, 'node_modules', '.bin', 'tsc');
const tsSource = `
import { parseMD, type ParsedDoc } from '@gitinfographics/parser';
import { buildRuleSpec, type InfographicSpec } from '@gitinfographics/analyzer';
import { renderSVG, safeHttpUrl, THEMES } from '@gitinfographics/renderer';
const doc: ParsedDoc = parseMD('# x');
const spec: InfographicSpec = buildRuleSpec(doc, null);
const svg: string = renderSVG(spec, 'midnight', { layout: 'mobile' });
export const info: [number, number, boolean] = [svg.length, Object.keys(THEMES).length, safeHttpUrl('javascript:1') === ''];
// If the types had silently degraded to \`any\`, this directive would be unused and tsc would fail.
// @ts-expect-error title is a string
export const wrong: number = doc.title;
`;
const tsCases = {
  'ts-nodenext-esm': { type: 'module', module: 'nodenext', moduleResolution: 'nodenext' },
  'ts-nodenext-cjs': { type: 'commonjs', module: 'nodenext', moduleResolution: 'nodenext' },
  'ts-bundler': { type: 'module', module: 'esnext', moduleResolution: 'bundler' },
};
for (const [dir, c] of Object.entries(tsCases)) {
  const d = path.join(tmp, dir);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ type: c.type }));
  fs.writeFileSync(path.join(d, 'a.ts'), tsSource);
  fs.writeFileSync(
    path.join(d, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        module: c.module, moduleResolution: c.moduleResolution, target: 'es2022',
        strict: true, noEmit: true, skipLibCheck: false, types: [],
      },
      files: ['a.ts'],
    }),
  );
  try {
    run(`"${tsc}" -p tsconfig.json`, d);
  } catch (e) {
    console.error(`[smoke] TypeScript consumer check FAILED (${dir}):\n${e.stdout || ''}${e.stderr || ''}`);
    process.exit(1);
  }
}
console.log('[smoke] TypeScript types ok (nodenext ESM, nodenext CJS, bundler)');

console.log('=== SMOKE TEST PASSED ===');
