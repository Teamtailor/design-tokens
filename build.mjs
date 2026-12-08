// Builds src/output and dist/output from tokens.json. Run with `npm run build`.
import { readFileSync, writeFileSync } from 'node:fs';
import Color from 'colorjs.io';
import { loadSet, NAMESPACES, utilityName } from './resolve-tokens.mjs';

const tokens = JSON.parse(readFileSync('tokens.json', 'utf8'));

// Ramps that follow Tailwind end at 950; they used to end at 1000. Until apps
// have moved over, each such ramp also gets a deprecated 1000 equal to its 950.
// Remove this once nothing uses red-1000 and the like.
//
// Steps dropped when a ramp was remapped get the same treatment, pointing at
// the new step closest in colour. Remove each once nothing uses it.
const REMOVED_STEPS = {
  citron: { 25: '50', 975: '950' },
};

const alias = (t, ramp, step, target) => {
  const path = ['color', ramp, step];
  return { ...t, path, name: path.join('-'), deprecated: `use ${ramp}-${target}` };
};

const withDeprecatedSteps = (list) =>
  list.flatMap((t) => {
    const [, ramp, step] = t.path;
    const exists = (s) => list.some((o) => o.path[1] === ramp && o.path[2] === s);
    const removed = Object.entries(REMOVED_STEPS[ramp] ?? {})
      .filter(([from, to]) => to === step && !exists(from))
      .map(([from]) => alias(t, ramp, from, step));
    const before = removed.filter((a) => Number(a.path[2]) < Number(step));
    const after = removed.filter((a) => Number(a.path[2]) > Number(step));
    if (step === '950' && !exists('1000')) after.push(alias(t, ramp, '1000', '950'));
    return [...before, t, ...after];
  });

const spectrum = withDeprecatedSteps(loadSet(tokens, 'Spectrum'));
const light = loadSet(tokens, 'Light');
const dark = loadSet(tokens, 'Dark');

const camel = (key) => key.toLowerCase().replace(/-(\w)/g, (_, c) => c.toUpperCase());

const nest = (list, value, key = (k) => k) => {
  const root = {};
  for (const token of list) {
    const keys = token.path.slice(1).map(key);
    let node = root;
    for (const k of keys.slice(0, -1)) node = node[k] ??= {};
    node[keys.at(-1)] = value(token);
  }
  return root;
};

// React Native can't parse oklch(), so convert to hex / rgba.
const toHex = (color) => {
  try {
    return new Color(color).to('srgb').toString({ format: 'hex' });
  } catch {
    return color;
  }
};

const toRgba = (color, alpha) => {
  try {
    const rgb = new Color(color).to('srgb');
    const [r, g, b] = [rgb.r, rgb.g, rgb.b].map((c) => Math.round(Math.max(0, Math.min(255, c * 255))));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  } catch {
    return color;
  }
};

const RELATIVE = /oklch\(from\s+(.+?)\s+l\s+c\s+h\s*\/\s*([\d.]+)\)/;

const toReactNative = (value) => {
  if (value.includes('linear-gradient')) {
    return value
      .replace(new RegExp(RELATIVE, 'g'), (_, color, alpha) => toRgba(color, parseFloat(alpha)))
      .replace(/oklch\([^)]+\)/g, toHex);
  }
  const relative = value.match(RELATIVE);
  if (relative) return toRgba(relative[1], parseFloat(relative[2]));
  return value.startsWith('oklch(') ? toHex(value) : value;
};

const reactColors = (list) => nest(list, (t) => toReactNative(t.value), camel);

const cssVar = (t) => `  --${t.name}: ${t.value};${t.deprecated ? ` /* deprecated: ${t.deprecated} */` : ''}`;

const cssVars = (selector, list) => `${selector} {\n${list.map(cssVar).join('\n')}\n}`;

// The block is `inline` so utilities keep var(--color-…) rather than a theme
// variable resolved once at :root; that is what lets .theme-dark on a wrapper
// switch the functional colours.
const tailwindTheme = () => {
  const blocks = Object.entries(NAMESPACES).map(([namespace, groups]) =>
    groups
      .flatMap(([group, prefix]) =>
        light
          .filter((t) => t.path[1] === group)
          .map((t) => `  --${namespace}-${utilityName(t.path, prefix).join('-')}: var(--${t.name});`)
      )
      .join('\n')
  );
  const spectrumLines = spectrum.map(cssVar).join('\n');
  return `@theme inline {\n${[spectrumLines, ...blocks].join('\n\n')}\n}\n`;
};

// dist/ keeps the shape tsc used to emit, since apps install this package
// straight from git and read those files.
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

const typeOf = (obj, indent = '') =>
  `{\n${Object.entries(obj)
    .map(([k, v]) => {
      const key = IDENTIFIER.test(k) ? k : JSON.stringify(k);
      return `${indent}    ${key}: ${typeof v === 'string' ? 'string' : typeOf(v, indent + '    ')};`;
    })
    .join('\n')}\n${indent}}`;

const write = (path, content) => writeFileSync(path, content);

const writeModule = (name, obj) => {
  const json = (indent) => `module.exports = /** @type {const} */ ${JSON.stringify(obj, null, indent)};`;
  write(`src/output/${name}.js`, `/**\n * Do not edit directly\n */\n\n${json(2)}`);
  write(`dist/output/${name}.js`, `"use strict";\n/**\n * Do not edit directly\n */\n${json(4)}\n`);
  write(`dist/output/${name}.d.ts`, `declare const _exports: ${typeOf(obj)};\nexport = _exports;\n`);
};

writeModule('colors.spectrum.tailwind', nest(spectrum, (t) => t.value));
writeModule('colors.theme.tailwind', nest(light, (t) => `var(--${t.name})`));
writeModule('colors.spectrum.react', reactColors(spectrum));
writeModule('colors.theme.light.react', reactColors(light));
writeModule('colors.theme.dark.react', reactColors(dark));

write('src/output/colors-spectrum.css', cssVars(':root', spectrum));
write('src/output/theme-light.css', cssVars('.theme-light', light));
write('src/output/theme-dark.css', cssVars('.theme-dark', dark));
write('src/output/tailwind-theme.css', tailwindTheme());
