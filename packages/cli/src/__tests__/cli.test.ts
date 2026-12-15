import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { runCLI } from '../cli';

describe('GitInfoGraphics CLI', () => {
  const testDir = path.resolve(process.cwd(), '.tmp-cli-test');
  const readmePath = path.join(testDir, 'README.md');
  const outPath = path.join(testDir, 'infographic.svg');
  const configPath = path.join(testDir, '.gitinfographicsrc.json');

  beforeEach(() => {
    if (!fs.existsSync(testDir)) {
      fs.mkdirSync(testDir, { recursive: true });
    }
    fs.writeFileSync(
      readmePath,
      `# SuperTool
High-velocity automated deployment pipeline.

## Features
- Zero config
- Blazing fast
- Built with TypeScript

## Stats
- 10k+ stars
- 99.9% uptime
`,
      'utf8'
    );
  });

  afterEach(() => {
    try {
      if (fs.existsSync(testDir)) {
        fs.rmSync(testDir, { recursive: true, force: true });
      }
    } catch {}
  });

  it('prints version information', async () => {
    let output = '';
    const originalLog = console.log;
    console.log = (msg: string) => { output += msg; };
    try {
      await runCLI(['--version']);
      expect(output).toContain('gitinfographics v');
    } finally {
      console.log = originalLog;
    }
  });

  it('generates SVG infographic from markdown file', async () => {
    await runCLI([
      'generate',
      `--input=${readmePath}`,
      `--output=${outPath}`,
      '--theme=scandi-minimal',
      '--layout=desktop'
    ]);

    expect(fs.existsSync(outPath)).toBe(true);
    const content = fs.readFileSync(outPath, 'utf8');
    expect(content).toContain('<svg');
    expect(content).toContain('SuperTool');
    expect(content).toContain('Zero config');
    expect(content).toContain('</svg>');
  });

  it('initializes config file with init command', async () => {
    const origCwd = process.cwd();
    try {
      process.chdir(testDir);
      await runCLI(['init']);
      expect(fs.existsSync(configPath)).toBe(true);
      const conf = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      expect(conf.theme).toBe('scandi-minimal');
      expect(conf.layout).toBe('desktop');
    } finally {
      process.chdir(origCwd);
    }
  });

  it('generates a PNG when the output ends in .png', async () => {
    const pngPath = path.join(testDir, 'infographic.png');
    await runCLI(['generate', `--input=${readmePath}`, `--output=${pngPath}`, '--scale=1']);
    const buf = fs.readFileSync(pngPath);
    // PNG magic number
    expect([...buf.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(buf.length).toBeGreaterThan(1000);
  }, 30_000);

  it('rejects unsupported formats instead of silently writing SVG', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit:${code}`);
    }) as never);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(
        runCLI(['generate', `--input=${readmePath}`, `--output=${outPath}`, '--format=pdf'])
      ).rejects.toThrow('exit:1');
      expect(fs.existsSync(outPath)).toBe(false);
    } finally {
      exit.mockRestore();
      err.mockRestore();
    }
  });

  it('accepts the documented short flags (-i, -o, -f) exactly like the long ones', async () => {
    const shortOut = path.join(testDir, 'short.svg');
    await runCLI(['generate', '-i', readmePath, '-o', shortOut]);
    const longOut = path.join(testDir, 'long.svg');
    await runCLI(['generate', '--input', readmePath, '--output', longOut]);
    expect(fs.readFileSync(shortOut, 'utf8')).toBe(fs.readFileSync(longOut, 'utf8'));
    const pngOut = path.join(testDir, 'short.png');
    await runCLI(['generate', '-i', readmePath, '-o', pngOut, '-f', 'png', '--scale', '1']);
    expect(fs.readFileSync(pngOut).subarray(1, 4).toString()).toBe('PNG');
  }, 30_000);

  it('does not swallow a following argument after a boolean flag', async () => {
    const out = path.join(testDir, 'noqr.svg');
    await runCLI(['generate', '--no-qr', '-i', readmePath, '-o', out]);
    expect(fs.existsSync(out)).toBe(true);
  });

  it('reports a missing option value clearly instead of crashing', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit:${code}`);
    }) as never);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(runCLI(['generate', '-i', readmePath, '-o'])).rejects.toThrow();
      const printed = err.mock.calls.flat().join(' ');
      expect(printed).toMatch(/-o requires a value/);
      expect(printed).not.toMatch(/toLowerCase|not a function/);
    } finally {
      exit.mockRestore();
      err.mockRestore();
    }
  });
});
