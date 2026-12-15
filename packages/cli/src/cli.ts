#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { parseMD } from '@gitinfographics/parser';
import { buildRuleSpec } from '@gitinfographics/analyzer';
import { renderSVG } from '@gitinfographics/renderer';
import type { GitHubMeta, VariantMap } from '@gitinfographics/renderer';

// Injected at build time by scripts/build-cli.mjs (undefined when run from source / tests).
declare const __CLI_VERSION__: string | undefined;
const VERSION = typeof __CLI_VERSION__ !== 'undefined' ? __CLI_VERSION__ : '1.0.0';

const GITHUB_HOSTS = new Set(['api.github.com', 'raw.githubusercontent.com']);

interface CLIConfig {
  theme?: string;
  layout?: 'desktop' | 'mobile';
  output?: string;
  format?: 'svg' | 'png';
  scale?: number;
  showQR?: boolean;
  qrUrl?: string;
  variants?: VariantMap;
}

const DEFAULT_CONFIG_FILES = ['.gitinfographicsrc', '.gitinfographicsrc.json'];

function loadConfigFile(customPath?: string): CLIConfig {
  const candidates = customPath ? [customPath] : DEFAULT_CONFIG_FILES;
  for (const file of candidates) {
    const fullPath = path.resolve(process.cwd(), file);
    if (fs.existsSync(fullPath)) {
      try {
        const content = fs.readFileSync(fullPath, 'utf8');
        return JSON.parse(content);
      } catch (e) {
        console.warn(`[gitinfographics] Warning: Failed to parse config file ${file}:`, e);
      }
    }
  }
  return {};
}

// Flags that never take a value. Every other flag consumes the next argument as its value, so
// `-i README.md -o out.svg` and `--input README.md --output out.svg` behave identically.
const BOOLEAN_FLAGS = new Set(['no-qr', 'h', 'help', 'v', 'version']);
// Flags that require a value; passing one without it is reported clearly instead of crashing later.
const VALUE_FLAGS = new Set([
  'input', 'i', 'output', 'o', 'format', 'f', 'theme', 'layout', 'repo', 'r', 'token', 'scale', 'config',
]);

function parseArgs(args: string[]): { command: string; flags: Record<string, string | boolean> } {
  const flags: Record<string, string | boolean> = {};
  let command = 'help';
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') continue;
    if (arg.startsWith('-') && arg.length > 1) {
      const body = arg.startsWith('--') ? arg.slice(2) : arg.slice(1);
      const eqIdx = body.indexOf('=');
      if (eqIdx !== -1) {
        flags[body.slice(0, eqIdx)] = body.slice(eqIdx + 1);
        continue;
      }
      if (BOOLEAN_FLAGS.has(body)) {
        flags[body] = true;
      } else if (i + 1 < args.length && !args[i + 1].startsWith('-')) {
        flags[body] = args[i + 1];
        i++;
      } else {
        flags[body] = true;
      }
    } else {
      positional.push(arg);
    }
  }

  for (const key of VALUE_FLAGS) {
    if (flags[key] === true) {
      throw new Error(`Option ${key.length === 1 ? '-' : '--'}${key} requires a value.`);
    }
  }

  if (positional.length > 0) {
    command = positional[0];
  } else if (flags.h || flags.help) {
    command = 'help';
  } else if (flags.v || flags.version) {
    command = 'version';
  }

  return { command, flags };
}

function fetchUrl(url: string, token?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const headers: Record<string, string> = { 'User-Agent': 'GitInfoGraphics-CLI' };
    // Never leak the token to a non-GitHub host (e.g. via a redirect).
    if (token && u.protocol === 'https:' && GITHUB_HOSTS.has(u.hostname)) {
      headers.Authorization = `Bearer ${token}`;
    }
    const req = https.request(
      { hostname: u.hostname, path: u.pathname + u.search, method: 'GET', headers },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          fetchUrl(new URL(res.headers.location, url).toString(), token).then(resolve).catch(reject);
          return;
        }
        if (res.statusCode && res.statusCode >= 400) {
          const hint = res.statusCode === 403 || res.statusCode === 429
            ? ' (GitHub rate limit? Set GITHUB_TOKEN or pass --token)'
            : '';
          return reject(new Error(`HTTP ${res.statusCode} fetching ${url}${hint}`));
        }
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => resolve(data));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function fetchGitHubData(repoUrl: string, token?: string): Promise<{ markdown: string; meta: GitHubMeta }> {
  const match = repoUrl.match(/github\.com\/([^/]+)\/([^/]+)/);
  if (!match) {
    throw new Error(`Invalid GitHub repository URL: ${repoUrl}`);
  }
  const owner = match[1];
  const repo = match[2].replace(/\.git$/, '');

  const repoJsonStr = await fetchUrl(`https://api.github.com/repos/${owner}/${repo}`, token);
  const repoData = JSON.parse(repoJsonStr);

  const defaultBranch = repoData.default_branch || 'main';
  let markdown = '';
  try {
    markdown = await fetchUrl(`https://raw.githubusercontent.com/${owner}/${repo}/${defaultBranch}/README.md`, token);
  } catch {
    markdown = await fetchUrl(`https://raw.githubusercontent.com/${owner}/${repo}/master/README.md`, token);
  }

  const meta: GitHubMeta = {
    owner,
    repo,
    description: repoData.description || '',
    url: repoData.html_url || `https://github.com/${owner}/${repo}`,
    stars: repoData.stargazers_count || 0,
    forks: repoData.forks_count || 0,
    openIssues: repoData.open_issues_count || 0,
    watchers: repoData.watchers_count || 0,
    license: repoData.license?.spdx_id || repoData.license?.name || undefined,
    language: repoData.language || undefined,
    topics: repoData.topics || [],
    pushedAt: repoData.pushed_at || undefined
  };

  return { markdown, meta };
}

function resolveToken(flags: Record<string, string | boolean>): string | undefined {
  if (typeof flags.token === 'string') return flags.token;
  return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined;
}

/** Rasterize an SVG to PNG. @resvg/resvg-js is an optional dependency, loaded only when PNG is requested. */
export async function svgToPng(svg: string, scale = 2): Promise<Buffer> {
  let mod: typeof import('@resvg/resvg-js');
  try {
    mod = await import('@resvg/resvg-js');
  } catch {
    throw new Error(
      'PNG export needs the optional dependency @resvg/resvg-js. ' +
      'Reinstall without --omit=optional, or run: npm i -g @resvg/resvg-js'
    );
  }
  const resvg = new mod.Resvg(svg, {
    fitTo: { mode: 'zoom', value: scale },
    font: { loadSystemFonts: true }
  });
  return resvg.render().asPng();
}

export async function runCLI(argv: string[] = process.argv.slice(2)): Promise<void> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : err}`);
    console.error('Run "gitinfographics --help" for usage.');
    process.exit(1);
  }
  const { command, flags } = parsed;

  if (command === 'version' || flags.version || flags.v) {
    console.log(`gitinfographics v${VERSION}`);
    return;
  }

  if (command === 'help' || flags.help || flags.h) {
    console.log(`
GitInfoGraphics CLI - Deterministic SVG Infographics from READMEs

USAGE:
  gitinfographics <command> [options]

COMMANDS:
  init                     Initialize a .gitinfographicsrc configuration file
  generate [options]       Generate an infographic (SVG or PNG) from a README or GitHub repo
  export [options]         Alias of generate
  watch [options]          Watch a README.md file and auto-regenerate infographic
  batch [options]          Process multiple repositories in a single run
  help                     Display this help information

OPTIONS:
  --input, -i <path>       Input markdown file path (default: ./README.md)
  --repo, -r <url>         GitHub repository URL (e.g., https://github.com/owner/repo)
  --output, -o <path>      Output file path (default: ./infographic.svg)
  --theme, -t <theme>      Theme: scandi-minimal | midnight | daylight | ember | forest
  --layout, -l <layout>    Layout mode: desktop | mobile (default: desktop)
  --format, -f <fmt>       Output format: svg | png (default: inferred from --output, else svg)
  --scale <n>              PNG pixel scale factor (default: 2)
  --token <token>          GitHub token (default: $GITHUB_TOKEN or $GH_TOKEN)
  --config, -c <path>      Custom config file path
  --qr                     Include QR code pointing to repository (default: on)
  --no-qr                  Disable QR code
  --repos <list>           Comma-separated list of GitHub repos for batch mode
  --list <file>            Text file containing repository URLs for batch mode
  --output-dir <dir>       Target directory for batch output (default: ./infographics)
`);
    return;
  }

  const config = loadConfigFile(typeof flags.config === 'string' ? flags.config : undefined);

  if (command === 'init') {
    const targetFile = path.resolve(process.cwd(), '.gitinfographicsrc.json');
    if (fs.existsSync(targetFile) && !flags.force) {
      console.log(`Config file already exists at ${targetFile}. Use --force to overwrite.`);
      return;
    }
    const sampleConfig: CLIConfig = {
      theme: 'scandi-minimal',
      layout: 'desktop',
      output: 'infographic.svg',
      format: 'svg',
      showQR: true,
      variants: {
        'problem-solution': 0,
        features: 0,
        stats: 0
      }
    };
    fs.writeFileSync(targetFile, JSON.stringify(sampleConfig, null, 2) + '\n', 'utf8');
    console.log(`Created configuration file at ${targetFile}`);
    return;
  }

  if (command === 'generate' || command === 'export') {
    const theme = (flags.theme as string) || config.theme || 'scandi-minimal';
    const layout = ((flags.layout as string) || config.layout || 'desktop') as 'desktop' | 'mobile';
    const outPath = (flags.output as string) || (flags.o as string) || config.output || 'infographic.svg';
    const showQR = flags['no-qr'] ? false : (flags.qr !== undefined ? Boolean(flags.qr) : (config.showQR ?? true));
    const repoUrl = (flags.repo as string) || (flags.r as string);
    const inputPath = (flags.input as string) || (flags.i as string) || './README.md';
    const token = resolveToken(flags);
    const rawFormat = ((flags.format as string) || (flags.f as string) || config.format || '').toLowerCase();
    const format = rawFormat || (outPath.toLowerCase().endsWith('.png') ? 'png' : 'svg');
    if (format !== 'svg' && format !== 'png') {
      console.error(`Unsupported format "${format}". Supported formats: svg, png.`);
      process.exit(1);
    }
    const scale = Number(flags.scale ?? config.scale ?? 2);
    if (!Number.isFinite(scale) || scale <= 0 || scale > 8) {
      console.error('--scale must be a number between 0 and 8.');
      process.exit(1);
    }

    let markdown = '';
    let meta: GitHubMeta | undefined;

    if (repoUrl) {
      console.log(`Fetching repository data from ${repoUrl}...`);
      const res = await fetchGitHubData(repoUrl, token);
      markdown = res.markdown;
      meta = res.meta;
    } else {
      const fullInput = path.resolve(process.cwd(), inputPath);
      if (!fs.existsSync(fullInput)) {
        console.error(`Input file not found: ${fullInput}`);
        process.exit(1);
      }
      markdown = fs.readFileSync(fullInput, 'utf8');
    }

    console.log(`Building infographic spec (Theme: ${theme}, Layout: ${layout})...`);
    const parsed = parseMD(markdown);
    const spec = buildRuleSpec(parsed, config.variants, meta);

    const svg = renderSVG(spec, theme, {
      layout,
      showQR,
      qrUrl: meta?.url || config.qrUrl
    });

    const targetOutput = path.resolve(process.cwd(), outPath);
    const targetDir = path.dirname(targetOutput);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    if (format === 'png') {
      const png = await svgToPng(svg, scale);
      fs.writeFileSync(targetOutput, png);
      console.log(`Successfully generated infographic at: ${targetOutput} (${png.length} bytes, PNG @${scale}x)`);
    } else {
      fs.writeFileSync(targetOutput, svg, 'utf8');
      console.log(`Successfully generated infographic at: ${targetOutput} (${Buffer.byteLength(svg, 'utf8')} bytes)`);
    }
    return;
  }

  if (command === 'watch') {
    const inputPath = (flags.input as string) || (flags.i as string) || './README.md';
    const outPath = (flags.output as string) || (flags.o as string) || config.output || 'infographic.svg';
    const theme = (flags.theme as string) || config.theme || 'scandi-minimal';
    const layout = ((flags.layout as string) || config.layout || 'desktop') as 'desktop' | 'mobile';
    const fullInput = path.resolve(process.cwd(), inputPath);

    if (!fs.existsSync(fullInput)) {
      console.error(`Watch target not found: ${fullInput}`);
      process.exit(1);
    }

    const rebuild = () => {
      try {
        const md = fs.readFileSync(fullInput, 'utf8');
        const parsed = parseMD(md);
        const spec = buildRuleSpec(parsed, config.variants);
        const svg = renderSVG(spec, theme, { layout, showQR: config.showQR ?? true });
        const targetOutput = path.resolve(process.cwd(), outPath);
        fs.writeFileSync(targetOutput, svg, 'utf8');
        console.log(`[${new Date().toLocaleTimeString()}] Rebuilt infographic -> ${targetOutput}`);
      } catch (err) {
        console.error(`[${new Date().toLocaleTimeString()}] Error rebuilding:`, err);
      }
    };

    rebuild();
    console.log(`Watching ${fullInput} for changes... (Press Ctrl+C to stop)`);
    let debounceTimer: NodeJS.Timeout | null = null;
    fs.watch(fullInput, () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(rebuild, 250);
    });
    return;
  }

  if (command === 'batch') {
    const outDir = path.resolve(process.cwd(), (flags['output-dir'] as string) || './infographics');
    if (!fs.existsSync(outDir)) {
      fs.mkdirSync(outDir, { recursive: true });
    }

    let repoList: string[] = [];
    if (flags.repos && typeof flags.repos === 'string') {
      repoList = flags.repos.split(',').map((r) => r.trim()).filter(Boolean);
    } else if (flags.list && typeof flags.list === 'string') {
      const listFile = path.resolve(process.cwd(), flags.list);
      if (fs.existsSync(listFile)) {
        repoList = fs.readFileSync(listFile, 'utf8').split('\n').map((r) => r.trim()).filter(Boolean);
      }
    }

    if (repoList.length === 0) {
      console.error('Batch error: No repositories specified. Use --repos="owner/repo,owner/repo2" or --list=file.txt');
      process.exit(1);
    }

    console.log(`Starting batch processing for ${repoList.length} repositories into ${outDir}...`);
    const theme = (flags.theme as string) || config.theme || 'scandi-minimal';
    const layout = ((flags.layout as string) || config.layout || 'desktop') as 'desktop' | 'mobile';

    for (let i = 0; i < repoList.length; i++) {
      const r = repoList[i];
      const repoUrl = r.startsWith('http') ? r : `https://github.com/${r}`;
      console.log(`[${i + 1}/${repoList.length}] Processing ${repoUrl}...`);
      try {
        const { markdown, meta } = await fetchGitHubData(repoUrl, resolveToken(flags));
        const parsed = parseMD(markdown);
        const spec = buildRuleSpec(parsed, config.variants, meta);
        const svg = renderSVG(spec, theme, { layout, showQR: true, qrUrl: meta.url });
        const fileName = `${meta.owner}_${meta.repo}.svg`;
        const dest = path.join(outDir, fileName);
        fs.writeFileSync(dest, svg, 'utf8');
        console.log(`  ✓ Saved ${dest}`);
      } catch (err) {
        console.error(`  ✕ Failed ${r}:`, err instanceof Error ? err.message : err);
      }
    }

    console.log(`Batch processing complete.`);
    return;
  }

  console.error(`Unknown command: ${command}. Run "gitinfographics help" for available commands.`);
  process.exit(1);
}
