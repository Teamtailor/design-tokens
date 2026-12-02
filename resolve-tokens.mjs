// Reads a token set and resolves its {color.x.y} references.
// Also names the Tailwind v4 utilities for each token.
// Shared by build.mjs and the local preview (preview/server.mjs).

// Keys become CSS variable names and object paths, so they must be
// lowercase kebab-case (or DEFAULT) to come out the same in every file.
const KEY = /^([a-z0-9]+(-[a-z0-9]+)*|DEFAULT)$/;

const flatten = (node, path = []) =>
  typeof node.value === 'string'
    ? [{ path, value: node.value }]
    : Object.entries(node).flatMap(([key, child]) => {
        if (!KEY.test(key)) throw new Error(`Bad token key "${key}" in ${path.join('.')}`);
        return flatten(child, [...path, key]);
      });

const lookup = (sets, ref) => {
  for (const set of sets) {
    const token = ref.split('.').reduce((node, key) => node?.[key], set);
    if (typeof token?.value === 'string') return token.value;
  }
  throw new Error(`Unknown reference {${ref}}`);
};

// Replaces every {color.x.y} in a value, including ones inside oklch(from …).
const resolve = (value, sets) =>
  value.replace(/\{([^}]+)\}/g, (_, ref) => resolve(lookup(sets, ref), sets));

// `ref` is the value as written in tokens.json, `value` the resolved one.
export const loadSet = (tokens, name) => {
  const sets = [tokens.Spectrum, tokens[name]];
  return flatten(tokens[name]).map(({ path, value }) => ({
    path,
    name: path.join('-').toLowerCase(),
    ref: value,
    value: resolve(value, sets),
  }));
};

// Tailwind v4 namespace for each functional colour group. A group listed with
// a prefix keeps it in the class name: icon tokens become text-icon-*.
export const NAMESPACES = {
  'background-color': [['background']],
  'border-color': [['border']],
  'outline-color': [['outline'], ['border']],
  'text-color': [['text'], ['icon', 'icon']],
  'box-shadow-color': [['background']],
};

export const utilityName = (path, prefix) => {
  const parts = [prefix, ...path.slice(2)].filter(Boolean);
  return parts.at(-1) === 'DEFAULT' ? parts.slice(0, -1) : parts;
};

// The class prefix Tailwind gives each namespace.
const UTILITY = {
  'background-color': 'bg',
  'border-color': 'border',
  'outline-color': 'outline',
  'text-color': 'text',
  'box-shadow-color': 'shadow',
};

// Every class the generated @theme block gives a functional token, e.g.
// background.neutral.weak → bg-neutral-weak, shadow-neutral-weak.
export const tailwindClasses = (token) =>
  Object.entries(NAMESPACES).flatMap(([namespace, groups]) =>
    groups
      .filter(([group]) => token.path[1] === group)
      .map(([, prefix]) => [UTILITY[namespace], ...utilityName(token.path, prefix)].join('-'))
  );
