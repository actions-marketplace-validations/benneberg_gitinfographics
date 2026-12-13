// Builds every brand asset from code, so the logo is reproducible and never drifts:
//
//   brand/*.svg            vector sources (tile icon, simplified favicon, full-bleed, maskable, wordmarks)
//   brand/avatar-512.png   org / npm avatar (full-bleed, safe for circle crops)
//   brand/social-preview.png   1280x640 GitHub social preview
//   public/*               favicon.svg, favicon.ico, icon.svg, apple-touch-icon, PWA icons
//
// Run: npm run brand
// Text is converted to outlines (Plus Jakarta Sans / Fira Code from @fontsource), so the SVG
// logos render identically everywhere without needing the fonts installed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import { Resvg } from '@resvg/resvg-js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const brandDir = path.join(root, 'brand');
const publicDir = path.join(root, 'public');
fs.mkdirSync(brandDir, { recursive: true });

// ---- palette (the only colors the brand uses) -----------------------------------------------
const NAVY = '#141923';
const ORANGE = '#FF5533';
const OFFWHITE = '#F7F9FC';
const MUTED = '#AEB7C7';
const CHIP = '#1F2634';

// ---- helpers -----------------------------------------------------------------------------------
const write = (file, data) => fs.writeFileSync(file, data);
const rel = (p) => path.relative(root, p);
const loadFont = (pkg, file) => {
  const buf = fs.readFileSync(path.join(root, 'node_modules', '@fontsource', pkg, 'files', file));
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
};
const render = (svg, width) => new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng();

const jakarta700 = loadFont('plus-jakarta-sans', 'plus-jakarta-sans-latin-700-normal.woff');
const jakarta800 = loadFont('plus-jakarta-sans', 'plus-jakarta-sans-latin-800-normal.woff');
const jakarta500 = loadFont('plus-jakarta-sans', 'plus-jakarta-sans-latin-500-normal.woff');
const fira500 = loadFont('fira-code', 'fira-code-latin-500-normal.woff');

/** Lay out text glyph by glyph (kerning applied) and return outline path data per color run. */
function textRuns(font, runs, x, baseline, size) {
  // opentype.js emits NaN for coordinates with float noise (e.g. 456.08000000000004), so round first.
  const r2 = (v) => Math.round(v * 100) / 100;
  baseline = r2(baseline);
  const scale = size / font.unitsPerEm;
  let cursor = x;
  const out = [];
  let prev = null;
  for (const { text, fill } of runs) {
    let d = '';
    for (const ch of text) {
      const glyph = font.charToGlyph(ch);
      if (prev) {
        try {
          const k = font.getKerningValue(prev, glyph);
          if (Number.isFinite(k)) cursor += k * scale;
        } catch { /* no kerning data */ }
      }
      const gd = glyph.getPath(r2(cursor), baseline, size).toPathData(2);
      // A single NaN makes renderers silently drop the rest of the path (text cut off mid-word).
      if (/NaN|undefined/.test(gd) || !Number.isFinite(cursor)) {
        throw new Error(`Bad outline for "${ch}" (baseline ${baseline}, size ${size})`);
      }
      d += gd;
      cursor += glyph.advanceWidth * scale;
      prev = glyph;
    }
    out.push({ d, fill });
  }
  return { paths: out, width: cursor - x };
}
const measure = (font, text, size) => textRuns(font, [{ text, fill: '#000' }], 0, 0, size).width;
const pathsToSvg = (paths) => paths.map((p) => `<path d="${p.d}" fill="${p.fill}"/>`).join('');
const capHeight = (font, size) => (font.tables.os2.sCapHeight / font.unitsPerEm) * size;

// ---- the icon ------------------------------------------------------------------------------------
// Detailed art: three bars, a trend line with two nodes, and the accent dot (reads as the "i" of Info).
const ART_DETAILED = {
  centerY: 241,
  svg: `
  <rect x="112" y="284" width="80" height="120" rx="20" fill="${OFFWHITE}"/>
  <rect x="216" y="216" width="80" height="188" rx="20" fill="${ORANGE}"/>
  <rect x="320" y="150" width="80" height="254" rx="20" fill="${ORANGE}"/>
  <path d="M152 344 L256 282 L360 124" fill="none" stroke="${NAVY}" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M152 344 L256 282 L360 124" fill="none" stroke="${OFFWHITE}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="152" cy="344" r="30" fill="${NAVY}"/><circle cx="152" cy="344" r="19" fill="${OFFWHITE}"/>
  <circle cx="256" cy="282" r="30" fill="${NAVY}"/><circle cx="256" cy="282" r="19" fill="${OFFWHITE}"/>
  <circle cx="360" cy="124" r="46" fill="${NAVY}"/><circle cx="360" cy="124" r="35" fill="${ORANGE}"/>`,
};
// Simplified art for favicons (below ~32px the line and nodes turn to mush).
const ART_SIMPLE = {
  centerY: 240,
  svg: `
  <rect x="104" y="272" width="96" height="140" rx="22" fill="${OFFWHITE}"/>
  <rect x="208" y="196" width="96" height="216" rx="22" fill="${ORANGE}"/>
  <rect x="312" y="150" width="96" height="262" rx="22" fill="${ORANGE}"/>
  <circle cx="360" cy="112" r="44" fill="${ORANGE}"/>`,
};

/** A 512x512 tile. rx=0 gives a full-bleed square (avatars, maskable, apple-touch). */
function tileSvg({ art, rx = 112, scale = 1, border = false }) {
  const t = `translate(256 256) scale(${scale}) translate(-256 -${art.centerY})`;
  const stroke = border
    ? `<rect x="2" y="2" width="508" height="508" rx="${Math.max(rx - 2, 0)}" fill="none" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="4"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="GitInfoGraphics">
  <rect width="512" height="512" rx="${rx}" fill="${NAVY}"/>
  <g transform="${t}">${art.svg}
  </g>${stroke}
</svg>
`;
}
const tileInner = (opts) => tileSvg(opts).replace(/^<svg[^>]*>\n/, '').replace(/<\/svg>\n?$/, '');

// ---- write SVG sources ---------------------------------------------------------------------------
const sources = {
  'icon.svg': tileSvg({ art: ART_DETAILED }),
  'favicon.svg': tileSvg({ art: ART_SIMPLE }),
  'icon-fullbleed.svg': tileSvg({ art: ART_DETAILED, rx: 0, scale: 0.9 }),
  'icon-maskable.svg': tileSvg({ art: ART_DETAILED, rx: 0, scale: 0.76 }),
};
for (const [name, svg] of Object.entries(sources)) write(path.join(brandDir, name), svg);

// ---- wordmark lockups ----------------------------------------------------------------------------
function lockup({ dark, art = ART_DETAILED }) {
  const ICON = 160;
  const GAP = 38;
  const SIZE = 104;
  const text = dark ? OFFWHITE : NAVY;
  const baseline = ICON / 2 + capHeight(jakarta700, SIZE) / 2;
  const { paths, width } = textRuns(
    jakarta700,
    [
      { text: 'Git', fill: text },
      { text: 'Info', fill: ORANGE },
      { text: 'Graphics', fill: text },
    ],
    ICON + GAP,
    baseline,
    SIZE,
  );
  const w = Math.ceil(ICON + GAP + width);
  const icon = tileInner({ art, border: dark });
  return {
    width: w,
    height: ICON,
    inner: `<g transform="scale(${ICON / 512})">${icon}</g>${pathsToSvg(paths)}`,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${ICON}" role="img" aria-label="GitInfoGraphics">${`<g transform="scale(${ICON / 512})">${icon}</g>`}${pathsToSvg(paths)}</svg>\n`,
  };
}
const lockLight = lockup({ dark: false });
const lockDark = lockup({ dark: true });
// The social preview shows the mark at ~64px, so it uses the simplified art.
const lockDarkSmall = lockup({ dark: true, art: ART_SIMPLE });
write(path.join(brandDir, 'logo-light.svg'), lockLight.svg);
write(path.join(brandDir, 'logo-dark.svg'), lockDark.svg);

// ---- rasters: favicon, apple-touch, PWA, avatar ---------------------------------------------------
function buildIco(sizes, svg) {
  const pngs = sizes.map((s) => render(svg, s));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach((png, i) => {
    const s = sizes[i];
    dir.writeUInt8(s >= 256 ? 0 : s, i * 16);
    dir.writeUInt8(s >= 256 ? 0 : s, i * 16 + 1);
    dir.writeUInt8(0, i * 16 + 2);
    dir.writeUInt8(0, i * 16 + 3);
    dir.writeUInt16LE(1, i * 16 + 4);
    dir.writeUInt16LE(32, i * 16 + 6);
    dir.writeUInt32LE(png.length, i * 16 + 8);
    dir.writeUInt32LE(offset, i * 16 + 12);
    offset += png.length;
  });
  return Buffer.concat([header, dir, ...pngs]);
}

fs.copyFileSync(path.join(brandDir, 'favicon.svg'), path.join(publicDir, 'favicon.svg'));
fs.copyFileSync(path.join(brandDir, 'icon.svg'), path.join(publicDir, 'icon.svg'));
write(path.join(publicDir, 'favicon.ico'), buildIco([16, 32, 48], sources['favicon.svg']));
write(path.join(publicDir, 'apple-touch-icon.png'), render(sources['icon-fullbleed.svg'], 180));
write(path.join(publicDir, 'pwa-192x192.png'), render(sources['icon.svg'], 192));
write(path.join(publicDir, 'pwa-512x512.png'), render(sources['icon.svg'], 512));
write(path.join(publicDir, 'pwa-maskable-512x512.png'), render(sources['icon-maskable.svg'], 512));
write(path.join(brandDir, 'avatar-512.png'), render(sources['icon-fullbleed.svg'], 512));

// ---- social preview (1280x640) ---------------------------------------------------------------------
function fitSize(font, text, maxWidth, size) {
  let s = size;
  while (measure(font, text, s) > maxWidth && s > 20) s -= 1;
  return s;
}
const LEFT = 96;
const TEXT_MAX = 740;
const l1 = 'README in.';
const s1 = fitSize(jakarta800, 'Infographic out.', TEXT_MAX, 84);
const line1 = textRuns(jakarta800, [{ text: l1, fill: OFFWHITE }], LEFT, 292, s1);
const line2 = textRuns(
  jakarta800,
  [{ text: 'Infographic ', fill: OFFWHITE }, { text: 'out.', fill: ORANGE }],
  LEFT, 292 + s1 * 1.12, s1,
);
const subText = 'Deterministic. Offline. No AI, no API key.';
const subSize = fitSize(jakarta500, subText, TEXT_MAX, 34);
const sub = textRuns(jakarta500, [{ text: subText, fill: MUTED }], LEFT, 292 + s1 * 1.12 + 70, subSize);
const cmdSize = 26;
const cmdPrefix = '$ ';
const cmdText = 'npx gitinfographics generate -i README.md';
const cmdWidth = measure(fira500, cmdPrefix + cmdText, cmdSize);
const chipY = 508;
const cmd = textRuns(
  fira500,
  [{ text: cmdPrefix, fill: ORANGE }, { text: cmdText, fill: OFFWHITE }],
  LEFT + 28, chipY + 41, cmdSize,
);
const lockScale = 64 / lockDarkSmall.height; // lockup 64px tall

let thumb = '';
const heroFile = path.join(root, 'docs', 'infographic-mobile.svg');
if (fs.existsSync(heroFile)) {
  const png = render(fs.readFileSync(heroFile, 'utf8'), 340);
  const b64 = png.toString('base64');
  thumb = `
  <defs>
    <clipPath id="thumbClip"><rect x="880" y="56" width="340" height="700" rx="22"/></clipPath>
    <filter id="shadow" x="-20%" y="-10%" width="140%" height="130%"><feGaussianBlur stdDeviation="14"/></filter>
  </defs>
  <rect x="880" y="72" width="340" height="700" rx="22" fill="#000" opacity="0.45" filter="url(#shadow)"/>
  <g clip-path="url(#thumbClip)">
    <rect x="880" y="56" width="340" height="700" fill="#FAFAF9"/>
    <image x="880" y="56" width="340" href="data:image/png;base64,${b64}" preserveAspectRatio="xMidYMin meet"/>
  </g>`;
}
const social = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 640" width="1280" height="640">
  <rect width="1280" height="640" fill="${NAVY}"/>
  <g transform="translate(${LEFT} 72) scale(${lockScale})">${lockDarkSmall.inner}</g>
  ${pathsToSvg(line1.paths)}${pathsToSvg(line2.paths)}${pathsToSvg(sub.paths)}
  <rect x="${LEFT}" y="${chipY}" width="${Math.ceil(cmdWidth + 56)}" height="62" rx="16" fill="${CHIP}"/>
  ${pathsToSvg(cmd.paths)}
  ${thumb}
</svg>
`;
write(path.join(brandDir, 'social-preview.svg'), social);
write(path.join(brandDir, 'social-preview.png'), render(social, 1280));

console.log('Brand assets written:');
for (const f of [
  ...Object.keys(sources).map((n) => path.join(brandDir, n)),
  path.join(brandDir, 'logo-light.svg'), path.join(brandDir, 'logo-dark.svg'),
  path.join(brandDir, 'avatar-512.png'), path.join(brandDir, 'social-preview.png'),
  path.join(publicDir, 'favicon.svg'), path.join(publicDir, 'favicon.ico'), path.join(publicDir, 'icon.svg'),
  path.join(publicDir, 'apple-touch-icon.png'), path.join(publicDir, 'pwa-192x192.png'),
  path.join(publicDir, 'pwa-512x512.png'), path.join(publicDir, 'pwa-maskable-512x512.png'),
]) console.log(' ', rel(f), `${fs.statSync(f).size} B`);
