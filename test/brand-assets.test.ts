import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const pub = (f: string) => path.join(root, 'public', f);

/** Reads width/height from a PNG's IHDR chunk. */
function pngSize(file: string): [number, number] {
  const buf = fs.readFileSync(file);
  expect(buf.subarray(1, 4).toString(), `${file} is not a PNG`).toBe('PNG');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

describe('brand assets', () => {
  const manifest = JSON.parse(fs.readFileSync(pub('manifest.json'), 'utf8'));

  it('every manifest icon exists and has the size it declares', () => {
    for (const icon of manifest.icons as { src: string; sizes: string; type: string }[]) {
      const file = pub(icon.src);
      expect(fs.existsSync(file), `${icon.src} is missing`).toBe(true);
      if (icon.type === 'image/png') {
        const [w, h] = pngSize(file);
        expect(`${w}x${h}`, icon.src).toBe(icon.sizes);
      }
    }
  });

  it('manifest icon paths are relative so they work under a sub-path', () => {
    for (const icon of manifest.icons as { src: string }[]) expect(icon.src.startsWith('/')).toBe(false);
  });

  it('index.html only links icons that exist', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const hrefs = [...html.matchAll(/<link[^>]+rel="(?:icon|apple-touch-icon|manifest)"[^>]*href="\/([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs.length).toBeGreaterThanOrEqual(4);
    for (const href of hrefs) expect(fs.existsSync(pub(href)), `${href} is missing`).toBe(true);
  });

  it('favicon.ico is a real multi-size ICO (16, 32 and 48)', () => {
    const buf = fs.readFileSync(pub('favicon.ico'));
    expect([buf.readUInt16LE(0), buf.readUInt16LE(2)]).toEqual([0, 1]); // ICO header
    const count = buf.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, i) => buf.readUInt8(6 + i * 16));
    expect(sizes.sort((a, b) => a - b)).toEqual([16, 32, 48]);
  });

  it('apple-touch icon is 180x180 and the avatar is 512x512', () => {
    expect(pngSize(pub('apple-touch-icon.png'))).toEqual([180, 180]);
    expect(pngSize(path.join(root, 'brand', 'avatar-512.png'))).toEqual([512, 512]);
  });

  it('social preview is exactly 1280x640 (GitHub recommendation)', () => {
    expect(pngSize(path.join(root, 'brand', 'social-preview.png'))).toEqual([1280, 640]);
  });

  it('brand SVGs are static (no scripts, no external references)', () => {
    for (const dir of ['brand', 'public']) {
      for (const f of fs.readdirSync(path.join(root, dir)).filter((n) => n.endsWith('.svg'))) {
        const svg = fs.readFileSync(path.join(root, dir, f), 'utf8');
        expect(svg, f).not.toMatch(/<script|onload=|javascript:/i);
        expect(svg, f).not.toMatch(/(?:href|src)="https?:/i);
      }
    }
  });

  it('uses only the three brand colors in the icon', () => {
    const svg = fs.readFileSync(path.join(root, 'brand', 'icon.svg'), 'utf8');
    const colors = new Set([...svg.matchAll(/#[0-9A-Fa-f]{6}/g)].map((m) => m[0].toUpperCase()));
    expect([...colors].sort()).toEqual(['#141923', '#F7F9FC', '#FF5533'].sort());
  });
});
