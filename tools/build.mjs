#!/usr/bin/env node
// Builds the site in src/site/ into one self-contained index.html: styles, scripts and photos inlined.
// Only fonts, GSAP, EmailJS and three.js stay on the CDN, at fixed versions.
//
// Usage: node tools/build.mjs [--out index.html]

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'src', 'site');
const ESBUILD = 'esbuild@0.28.2';

const outFlag = process.argv.indexOf('--out');
const OUT = resolve(ROOT, outFlag > -1 ? process.argv[outFlag + 1] : 'index.html');

const esbuild = (args) => execFileSync('npx', ['--yes', ESBUILD, ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const kb = (text) => `${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`;

let html = readFileSync(join(SITE, 'index.html'), 'utf8');
const work = mkdtempSync(join(tmpdir(), 'cb-build-'));

try {
  // ---- styles: every local stylesheet, in page order, minified into one <style> ----
  const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">\n?/g)];
  const entry = join(work, 'all.css');
  writeFileSync(entry, sheets.map((m) => `@import ${JSON.stringify(join(SITE, m[1]))};`).join('\n'));
  const css = esbuild([entry, '--bundle', '--minify', '--external:https://*', '--log-level=warning']).trim();
  sheets.forEach((m, i) => { html = html.replace(m[0], i === 0 ? `<style>${css}</style>\n` : ''); });

  // ---- scripts: the module and everything it imports, as one inline module ----
  const script = html.match(/<script type="module" src="([^"]+)"><\/script>/);
  const js = esbuild([join(SITE, script[1]), '--bundle', '--format=esm', '--minify', '--target=es2020', '--external:https://*', '--legal-comments=none', '--log-level=warning']).trim();
  // A closing script tag inside the code would end the element early.
  html = html.replace(script[0], () => `<script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script>`);

  // ---- photos: inlined as data, so the page is a single file ----
  const photos = new Map();
  html = html.replace(/(src|href)="(\.\.\/photos\/[^"]+\.webp)"/g, (whole, attr, path) => {
    if (!photos.has(path)) photos.set(path, `data:image/webp;base64,${readFileSync(join(SITE, path)).toString('base64')}`);
    return `${attr}="${photos.get(path)}"`;
  });
  // A preload hint for a picture that is already in the file would only repeat it.
  html = html.replace(/<link rel="preload" as="image" href="data:[^"]+">\n?/g, '');

  const left = [...html.matchAll(/(?:src|href)="(?!https:|#|mailto:|tel:|data:)([^"]+)"/g)].map((m) => m[1]);
  if (left.length) throw new Error(`Still pointing at local files: ${left.join(', ')}`);

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, html);
  console.log(`${OUT}\n  total ${kb(html)}  styles ${kb(css)}  scripts ${kb(js)}  photos ${[...photos.values()].map(kb).join(' + ')}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
