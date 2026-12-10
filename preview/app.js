import Color from '/color.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const store = {
  get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(`token-preview:${key}`)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`token-preview:${key}`, JSON.stringify(value));
    } catch {}
  },
};

const prefersDark = matchMedia('(prefers-color-scheme: dark)').matches;
const state = {
  data: null,
  now: null, // context for the current tokens
  then: null, // context for the base revision, or null
  diff: null,
  search: '',
  pageTheme: store.get('pageTheme', prefersDark ? 'dark' : 'light'),
  tailwind: store.get('tailwind', true),
  contrast: { theme: 'light', fg: 'text.neutral', bg: 'surfaces', failing: false, ...store.get('contrast', {}) },
  closed: new Set(store.get('closed', ['background.decorative', 'border.decorative', 'text.decorative', 'icon.decorative'])),
};

const SETS = ['spectrum', 'light', 'dark'];
const THEMES = ['light', 'dark'];
const GROUPS = ['background', 'border', 'outline', 'text', 'icon'];

// ---- Token naming

const label = (t) => t.path.slice(1).filter((k) => k !== 'DEFAULT').join('.');
const group = (t) => t.path[1];
const sub = (t) => (t.path.length > 3 ? t.path[2] : 'base');
const key = (t) => `${group(t)}.${sub(t)}`;
const cssVar = (t) => `var(--${t.name})`;
const refLabel = (ref) => ref.replace(/\{color\.([^}]+)\}/g, '$1').replace(/\.DEFAULT\b/g, '');
const matches = (t) =>
  !state.search ||
  label(t).includes(state.search) ||
  refLabel(t.ref).toLowerCase().includes(state.search) ||
  (t.classes ?? []).some((c) => c.includes(state.search));

// ---- Colour maths. The browser resolves every value (oklch(from …) included),
// then Color.js composites translucent colours and measures WCAG 2 contrast.

const probe = $('probe');
const parsed = new Map();
const parse = (value) => {
  if (parsed.has(value)) return parsed.get(value);
  let color = null;
  if (!value.includes('gradient')) {
    probe.style.color = '';
    probe.style.color = value;
    if (probe.style.color) {
      try {
        color = new Color(getComputedStyle(probe).color);
      } catch {}
    }
  }
  parsed.set(value, color);
  return color;
};

const WHITE = new Color('srgb', [1, 1, 1]);
const over = (top, under) => {
  const alpha = Number.isFinite(top.alpha) ? top.alpha : 1;
  const t = top.to('srgb').toGamut({ space: 'srgb' }).coords;
  return new Color('srgb', t.map((v, i) => (v || 0) * alpha + under.coords[i] * (1 - alpha)));
};

const context = (sets) => {
  const index = Object.fromEntries(SETS.map((s) => [s, new Map(sets[s].map((t) => [t.name, t]))]));
  const canvas = {};
  for (const theme of THEMES) {
    const c = index[theme].get('color-background-canvas');
    canvas[theme] = c && parse(c.value) ? over(parse(c.value), WHITE) : WHITE;
  }
  return { sets, index, canvas };
};

// Contrast of a foreground on a background (or on the canvas), both composited.
const ratio = (ctx, theme, fgValue, bgValue) => {
  const fg = parse(fgValue);
  const bg = bgValue ? parse(bgValue) : null;
  if (!fg || (bgValue && !bg)) return null;
  const under = bg ? over(bg, ctx.canvas[theme]) : ctx.canvas[theme];
  return over(fg, under).contrast(under, 'WCAG21');
};

const needs = (t) => (group(t) === 'text' ? 4.5 : 3);
const verdict = (r, t) => {
  if (r == null) return null;
  if (t.name.includes('disabled')) return 'exempt';
  if (r >= needs(t)) return 'pass';
  return group(t) === 'text' && r >= 3 ? 'large' : 'fail';
};
const VERDICT_TEXT = {
  pass: 'Passes',
  large: 'Passes for large text only (3:1)',
  fail: 'Fails',
  exempt: 'Disabled, exempt from WCAG',
};
const badge = (r, t, where = 'the canvas') => {
  const v = verdict(r, t);
  if (!v) return '';
  const title = `${r.toFixed(2)}:1 on ${where}. ${VERDICT_TEXT[v]} (needs ${needs(t)}:1).`;
  return `<span class="ratio ${v}" title="${esc(title)}">${r.toFixed(2)}</span>`;
};

// ---- Changes since the base revision

const computeDiff = () => {
  if (!state.then) return null;
  const out = {};
  for (const s of SETS) {
    const before = state.then.index[s];
    const after = state.now.index[s];
    const changed = state.now.sets[s]
      .filter((t) => before.has(t.name) && (before.get(t.name).value !== t.value || before.get(t.name).ref !== t.ref))
      .map((t) => ({ t, was: before.get(t.name) }));
    const added = state.now.sets[s].filter((t) => !before.has(t.name));
    const removed = state.then.sets[s].filter((t) => !after.has(t.name));
    const was = new Map(changed.map((c) => [c.t.name, c.was]));
    out[s] = { changed, added, removed, was, addedNames: new Set(added.map((t) => t.name)) };
  }
  out.total = SETS.reduce((n, s) => n + out[s].changed.length + out[s].added.length + out[s].removed.length, 0);
  return out;
};

const wasOf = (set, t) => state.diff?.[set].was.get(t.name);
const isNew = (set, t) => state.diff?.[set].addedNames.has(t.name);

// ---- Shared bits of markup

const ICON = '<svg class="icon-sample" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.2 14.2-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4-7 7Z"/></svg>';

const sample = (g, value) => {
  switch (g) {
    case 'border':
      return `<span class="box" style="border-color:${value}"></span>`;
    case 'outline':
      return `<span class="box ring" style="outline-color:${value}"></span>`;
    case 'text':
      return `<span class="text-sample" style="color:${value}">Aa Text</span>`;
    case 'icon':
      return `<span class="icon-wrap" style="color:${value}">${ICON}</span>`;
    default:
      return `<span class="chip checker"><span style="background:${value}"></span></span>`;
  }
};

const mini = (value) => `<span class="mini checker"><span style="background:${value}"></span></span>`;
const copyable = (t) => `data-copy="${esc(cssVar(t))}"`;

// The Tailwind classes the generated theme gives a token; click one to copy it.
const classList = (t) =>
  t.classes?.length
    ? `<span class="classes">${t.classes.map((c) => `<button type="button" class="cls" data-copy="${esc(c)}" title="Copy ${esc(c)}">${esc(c)}</button>`).join('')}</span>`
    : '';
const classHint = (t) => (t.classes?.length ? `<span class="cls-hint">${esc(t.classes[0])}</span>` : '');

// ---- Spectrum

const usage = () => {
  const uses = new Map();
  for (const theme of THEMES) {
    for (const t of state.now.sets[theme]) {
      for (const [, ref] of t.ref.matchAll(/\{color\.([^}]+)\}/g)) {
        const name = `color-${ref.replace(/\./g, '-').toLowerCase()}`;
        if (!uses.has(name)) uses.set(name, []);
        uses.get(name).push(`${theme}: ${label(t)}`);
      }
    }
  }
  return uses;
};

// Tailwind ramps whose name differs from ours.
const TAILWIND_NAME = { 'light-blue': 'sky', cerise: 'pink' };

// A row of Tailwind's colours under a ramp, step for step. Our 1000 is set
// against Tailwind's darkest step, 950, unless the ramp has its own 950.
const tailwindRow = (name, steps) => {
  const twName = TAILWIND_NAME[name] ?? name;
  const ramp = state.data.tailwind?.ramps?.[twName];
  if (!state.tailwind || !ramp) return { html: '', summary: '' };
  const version = state.data.tailwind.version;
  const has950 = steps.some((t) => t.path.at(-1) === '950');
  let same = 0;
  let compared = 0;
  const cells = steps.map((t) => {
    const ours = t.path.at(-1);
    const step = ramp[ours] ? ours : ours === '1000' && !has950 && ramp['950'] ? '950' : null;
    if (!step) return '<div class="tw-cell none"><span class="tw-chip"></span><span class="meta">not in Tailwind</span></div>';
    const a = parse(t.value);
    const b = parse(ramp[step]);
    const d = a && b ? a.deltaE(b, 'OK') * 100 : null;
    compared++;
    if (d != null && d < 0.5) same++;
    const cls = d == null ? '' : d < 0.5 ? 'same' : d < 2 ? 'close' : 'differs';
    const title = `Tailwind ${twName}-${step}: ${ramp[step]}${d == null ? '' : `\nDifference from ${name}-${ours}: ${d.toFixed(2)}`}`;
    return `<button type="button" class="tw-cell" data-copy="${esc(ramp[step])}" title="${esc(title)}">
      <span class="tw-chip" style="background:${ramp[step]}"></span>
      <span class="meta">${step}</span>
      <span class="delta ${cls}">${d == null ? '' : d < 0.5 ? 'same' : `Δ ${d.toFixed(1)}`}</span>
    </button>`;
  });
  return {
    html: `<div class="tw-label">Tailwind ${esc(version)} <code>${esc(twName)}</code></div>${cells.join('')}`,
    summary: ` · same as Tailwind ${esc(twName)} at ${same} of ${compared} step${compared === 1 ? '' : 's'}`,
  };
};

const renderSpectrum = () => {
  const uses = usage();
  const ramps = new Map();
  for (const t of state.now.sets.spectrum) {
    const ramp = t.path.length > 2 ? t.path[1] : 'base';
    if (!ramps.has(ramp)) ramps.set(ramp, []);
    ramps.get(ramp).push(t);
  }

  const html = [...ramps]
    .filter(([name, steps]) => !state.search || name.includes(state.search) || steps.some(matches))
    .map(([name, steps]) => {
      const lch = steps.map((t) => parse(t.value)?.to('oklch'));
      const line = (fn) =>
        lch.map((c, i) => (c ? `${i * 100 + 50},${(100 - fn(c) * 100).toFixed(1)}` : '')).filter(Boolean).join(' ');
      const cells = steps
        .map((t, i) => {
          const c = lch[i];
          const [l, ch, h] = c ? c.coords : [];
          const used = uses.get(t.name) ?? [];
          const was = wasOf('spectrum', t);
          const title = [`--${t.name}`, `bg-${t.name.replace(/^color-/, '')}, text-…, border-…`, t.value, used.length ? `Used by:\n${used.join('\n')}` : 'Not used by any theme token']
            .concat(was ? [`Before: ${was.value}`] : [])
            .join('\n');
          return `<button type="button" class="step${used.length ? '' : ' unused'}${was || isNew('spectrum', t) ? ' changed' : ''}" ${copyable(t)} title="${esc(title)}">
            <span class="chip checker"><span style="background:${cssVar(t)}"></span>${was ? `<span class="was-corner" style="background:${was.value}"></span>` : ''}</span>
            <span class="step-name">${esc(t.path.at(-1))}</span>
            <span class="meta">L ${c ? Math.round(l * 100) : '–'}</span>
            <span class="meta">C ${c ? ch.toFixed(3) : '–'}</span>
            <span class="meta">H ${c && Number.isFinite(h) && ch > 0.002 ? Math.round(h) : '–'}</span>
            <span class="uses">${used.length ? `${used.length} use${used.length === 1 ? '' : 's'}` : 'unused'}</span>
          </button>`;
        })
        .join('');
      const curve =
        steps.length > 2
          ? `<svg class="curve" viewBox="0 0 ${steps.length * 100} 100" preserveAspectRatio="none" aria-hidden="true">
              <polyline class="l" points="${line((c) => c.coords[0])}"/>
              <polyline class="c" points="${line((c) => Math.min(c.coords[1] / 0.4, 1))}"/>
            </svg>`
          : '';
      const tw = tailwindRow(name, steps);
      return `<section class="ramp">
        <h2>${esc(name)} <span class="muted">${steps.length} step${steps.length === 1 ? '' : 's'}${tw.summary}</span></h2>
        <div class="steps-scroll"><div class="steps" style="--n:${steps.length}">${cells}${curve}${tw.html}</div></div>
      </section>`;
    })
    .join('');

  return `<p class="lede">Lightness (L, solid line) and chroma (C, dashed, scaled to 0.4) in OKLCH under each ramp.
    Crossed-out steps aren't referenced by any light or dark token.
    Every step is a class with any colour utility, such as <code>bg-stone-100</code>, <code>text-stone-100</code> or <code>border-stone-100</code>.
    Click a swatch to copy its variable.</p>
    <div class="controls">
      <label class="check"><input type="checkbox" id="show-tailwind" ${state.tailwind ? 'checked' : ''}> Compare with Tailwind ${esc(state.data.tailwind?.version ?? '')}</label>
      ${state.tailwind ? '<span class="muted">Δ is the OKLCH colour difference ×100: under 0.5 is the same colour, about 2 is noticeable side by side. Click a Tailwind swatch to copy its value.</span>' : ''}
    </div>${html || empty()}`;
};

// ---- Themes

const themeCell = (t, theme) => {
  if (!t) return `<div class="cell theme-${theme} missing">Not in ${theme}</div>`;
  const g = group(t);
  const r = ['text', 'icon', 'border'].includes(g) ? ratio(state.now, theme, t.value) : null;
  const was = wasOf(theme, t);
  const wasHtml = was
    ? `<span class="was" title="${esc(`Before: ${was.value}`)}">was ${mini(was.value)} ${esc(refLabel(was.ref))}${
        r != null ? ` ${badge(ratio(state.then, theme, was.value), t)}` : ''
      }</span>`
    : isNew(theme, t)
      ? '<span class="was">new</span>'
      : '';
  return `<div class="cell theme-${theme}${was || isNew(theme, t) ? ' changed' : ''}" ${copyable(t)} title="${esc(t.value)}">
    ${sample(g, cssVar(t))}
    <span class="cell-meta"><span class="ref">${esc(refLabel(t.ref))}</span>${badge(r, t)}</span>
    ${wasHtml}
  </div>`;
};

const renderThemes = () => {
  const { light, dark } = state.now.index;
  const names = [...new Set([...light.keys(), ...dark.keys()])];
  const tokens = names.map((n) => light.get(n) ?? dark.get(n)).filter(matches);

  const html = GROUPS.map((g) => {
    const subs = new Map();
    for (const t of tokens.filter((t) => group(t) === g)) {
      if (!subs.has(key(t))) subs.set(key(t), []);
      subs.get(key(t)).push(t);
    }
    if (!subs.size) return '';
    const blocks = [...subs]
      .map(([k, list]) => {
        const changes = list.filter((t) => THEMES.some((th) => wasOf(th, t) || isNew(th, t))).length;
        const open = state.search || !state.closed.has(k);
        return `<details data-key="${k}" ${open ? 'open' : ''}>
          <summary>${esc(k.split('.')[1])} <span class="muted">${list.length}</span>${changes ? ` <span class="count">${changes} changed</span>` : ''}</summary>
          <div class="token-table">
            <div class="row head"><span>Token</span><span>Light</span><span>Dark</span></div>
            ${list
              .map(
                (t) => `<div class="row">
                  <div class="name"><code>${esc(label(t))}</code>${classList(t)}<span class="var">--${esc(t.name)}</span></div>
                  ${themeCell(light.get(t.name), 'light')}
                  ${themeCell(dark.get(t.name), 'dark')}
                </div>`
              )
              .join('')}
          </div>
        </details>`;
      })
      .join('');
    return `<section class="group"><h2>${g}</h2>${blocks}</section>`;
  }).join('');

  return `<p class="lede">Each theme on its own canvas. Ratios are WCAG 2 contrast against that canvas: text needs 4.5:1, icons and borders 3:1.
    Click a sample to copy its variable, or a class to copy the class.</p>${html || empty()}`;
};

// ---- Contrast

const SURFACES = (t) => group(t) === 'background' && (sub(t) === 'neutral' || /^canvas/.test(t.path[2]));

const optionList = (groups) => {
  const keys = new Set(state.now.sets.light.filter((t) => groups.includes(group(t))).map(key));
  return [...keys];
};

const select = (id, value, options) =>
  `<select id="${id}">${options.map(([v, text]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select>`;

const renderContrast = () => {
  const c = state.contrast;
  const fgKeys = optionList(['text', 'icon', 'border']);
  const bgKeys = optionList(['background']);
  if (!fgKeys.includes(c.fg)) c.fg = fgKeys[0];
  if (c.bg !== 'surfaces' && !bgKeys.includes(c.bg)) c.bg = 'surfaces';

  const list = state.now.sets[c.theme];
  const index = state.now.index[c.theme];
  const fgs = list.filter((t) => key(t) === c.fg && matches(t));
  const paired = c.fg.endsWith('.decorative') && c.bg === 'background.decorative';

  // Decorative against decorative only pairs tokens of the same hue.
  let columns;
  if (paired) {
    const variants = [...new Set(list.filter((t) => key(t) === c.bg).map((t) => t.path[4]))];
    columns = variants.map((v) => ({ title: v === 'DEFAULT' ? 'default' : v, pick: (fg) => index.get(`color-background-decorative-${fg.path[3]}-${v.toLowerCase()}`) }));
  } else {
    const bgs = list.filter((t) => (c.bg === 'surfaces' ? SURFACES(t) : key(t) === c.bg));
    columns = bgs.map((bg) => ({ title: label(bg).replace(/^background\./, ''), hint: bg.classes?.[0], bg, pick: () => bg }));
  }

  const tally = { pass: 0, large: 0, fail: 0, exempt: 0 };
  const rows = fgs
    .map((fg) => {
      const cells = columns.map((col) => {
        const bg = col.pick(fg);
        if (!bg) return { html: '<td class="none">–</td>', v: null };
        const r = ratio(state.now, c.theme, fg.value, bg.value);
        const v = verdict(r, fg);
        if (v) tally[v]++;
        const mark = group(fg) === 'icon' ? ICON : group(fg) === 'border' ? `<span class="box" style="border-color:${cssVar(fg)}"></span>` : 'Aa';
        return {
          v,
          html: `<td class="${c.failing && v !== 'fail' && v !== 'large' ? 'dim' : ''}" style="background:${cssVar(bg)}" title="${esc(`${label(fg)} on ${label(bg)}`)}">
            <span class="pair" style="color:${cssVar(fg)}">${mark}</span>${badge(r, fg, label(bg))}
          </td>`,
        };
      });
      if (c.failing && !cells.some((x) => x.v === 'fail' || x.v === 'large')) return '';
      return `<tr><th scope="row"><code>${esc(label(fg))}</code>${classHint(fg)}</th>${cells.map((x) => x.html).join('')}</tr>`;
    })
    .join('');

  const option = (k) => [k, k.replace('.base', ' (top level)')];
  const controls = `<div class="controls">
    <div class="segmented" role="group" aria-label="Theme">
      ${THEMES.map((th) => `<button type="button" data-contrast-theme="${th}" aria-pressed="${th === c.theme}">${th[0].toUpperCase() + th.slice(1)}</button>`).join('')}
    </div>
    <label>Foreground ${select('contrast-fg', c.fg, fgKeys.map(option))}</label>
    <label>on ${select('contrast-bg', c.bg, [['surfaces', 'canvas and neutral surfaces'], ...bgKeys.map(option)])}</label>
    <label class="check"><input type="checkbox" id="contrast-failing" ${c.failing ? 'checked' : ''}> Only rows that fail</label>
  </div>`;

  const summary = `<p class="summary">
    <span class="ratio pass">${tally.pass}</span> pass
    <span class="ratio large">${tally.large}</span> large text only
    <span class="ratio fail">${tally.fail}</span> fail
    ${tally.exempt ? `<span class="ratio exempt">${tally.exempt}</span> disabled` : ''}
    ${paired ? '<span class="muted">· Decorative tokens are paired by hue.</span>' : ''}
  </p>`;

  const table = rows
    ? `<div class="matrix-scroll"><table class="matrix theme-${c.theme}">
        <thead><tr><th></th>${columns.map((col) => `<th scope="col">${col.bg ? mini(cssVar(col.bg)) : ''}<span>${esc(col.title)}</span>${col.hint ? `<span class="cls-hint">${esc(col.hint)}</span>` : ''}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`
    : empty(c.failing ? 'Nothing fails here.' : undefined);

  return `<p class="lede">WCAG 2 contrast for every pair, with translucent colours composited on the theme canvas.
    Text needs 4.5:1 (3:1 when large); icons and borders need 3:1.</p>${controls}${summary}${table}`;
};

// ---- Changes

const renderChanges = () => {
  const base = state.data.base.label;
  if (!state.then) return `<p class="lede">Couldn't read tokens.json at <code>${esc(base)}</code>, so there is nothing to compare with.</p>`;
  if (!state.diff.total)
    return `<p class="lede">No changes compared with <code>${esc(base)}</code>. Edit tokens.json and save; this page updates on its own.</p>`;

  const side = (t, theme) => {
    if (!t) return '<span class="muted">–</span>';
    return `${mini(t.value)} <span class="ref">${esc(refLabel(t.ref))}</span>`;
  };
  const contrast = (set, before, after, t) => {
    if (set === 'spectrum' || !['text', 'icon', 'border'].includes(group(t))) return '';
    const a = before ? ratio(state.then, set, before.value) : null;
    const b = after ? ratio(state.now, set, after.value) : null;
    return `${a != null ? badge(a, t) : ''}${a != null && b != null ? ' → ' : ''}${b != null ? badge(b, t) : ''}`;
  };

  const sections = SETS.map((s) => {
    const d = state.diff[s];
    const items = [
      ...d.changed.map(({ t, was }) => ({ t, before: was, after: t, note: was.ref === t.ref ? 'through its reference' : '' })),
      ...d.added.map((t) => ({ t, before: null, after: t, note: 'added' })),
      ...d.removed.map((t) => ({ t, before: t, after: null, note: 'removed' })),
    ].filter(({ t }) => matches(t));
    if (!items.length) return '';
    return `<section class="group"><h2>${s} <span class="muted">${items.length}</span></h2>
      <div class="change-table">
        ${items
          .map(
            ({ t, before, after, note }) => `<div class="change">
              <span class="name-cell"><code>${esc(label(t))}</code>${classHint(t)}</span>
              <span class="side">${side(before, s)}</span>
              <span class="arrow" aria-hidden="true">→</span>
              <span class="side">${side(after, s)}</span>
              <span class="contrast">${contrast(s, before, after, t)}</span>
              <span class="muted note">${note}</span>
            </div>`
          )
          .join('')}
      </div></section>`;
  }).join('');

  return `<p class="lede">Everything that differs from <code>${esc(base)}</code>, including theme tokens whose value moved because a spectrum step they point at changed.
    Contrast is against each theme's canvas, before → after. Compare with another revision with <code>npm run preview -- --base origin/main</code>.</p>${sections || empty()}`;
};

const empty = (text = 'No tokens match the filter.') => `<p class="empty">${text}</p>`;

// ---- Page

const VIEWS = { spectrum: renderSpectrum, themes: renderThemes, contrast: renderContrast, changes: renderChanges };
const current = () => (location.hash.slice(1) in VIEWS ? location.hash.slice(1) : 'spectrum');

const render = () => {
  document.body.className = `theme-${state.pageTheme}`;
  $('page-theme').textContent = state.pageTheme === 'dark' ? 'Light page' : 'Dark page';
  for (const a of $('tabs').querySelectorAll('a')) a.classList.toggle('active', a.hash === `#${current()}`);
  if (!state.now) return;
  $('change-count').textContent = state.diff?.total || '';
  $('view').innerHTML = VIEWS[current()]();
};

const vars = (list) => list.map((t) => `  --${t.name}: ${t.value};`).join('\n');

const refresh = async () => {
  const data = await (await fetch('/data', { cache: 'no-store' })).json();
  state.data = data;
  $('banner').hidden = !data.error;
  $('banner').textContent = data.error
    ? `tokens.json can't be read: ${data.error}. ${data.current ? 'Showing the last version that worked.' : ''}`
    : '';
  if (!data.current) return render();
  $('tokens').textContent = `:root {\n${vars(data.current.spectrum)}\n}\n.theme-light {\n${vars(data.current.light)}\n}\n.theme-dark {\n${vars(data.current.dark)}\n}`;
  state.now = context(data.current);
  state.then = data.base.sets ? context(data.base.sets) : null;
  state.diff = computeDiff();
  render();
};

// ---- Events

const toast = (text) => {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 1400);
};

$('view').addEventListener('click', (e) => {
  const theme = e.target.closest('[data-contrast-theme]');
  if (theme) {
    state.contrast.theme = theme.dataset.contrastTheme;
    store.set('contrast', state.contrast);
    return render();
  }
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    navigator.clipboard?.writeText(copy.dataset.copy).then(
      () => toast(`Copied ${copy.dataset.copy}`),
      () => toast(copy.dataset.copy)
    );
  }
});

$('view').addEventListener('change', (e) => {
  const c = state.contrast;
  if (e.target.id === 'show-tailwind') {
    state.tailwind = e.target.checked;
    store.set('tailwind', state.tailwind);
    return render();
  }
  if (e.target.id === 'contrast-fg') c.fg = e.target.value;
  else if (e.target.id === 'contrast-bg') c.bg = e.target.value;
  else if (e.target.id === 'contrast-failing') c.failing = e.target.checked;
  else return;
  store.set('contrast', c);
  render();
});

// toggle doesn't bubble, so listen in the capture phase.
$('view').addEventListener(
  'toggle',
  (e) => {
    const k = e.target.dataset?.key;
    if (!k || state.search) return;
    if (e.target.open) state.closed.delete(k);
    else state.closed.add(k);
    store.set('closed', [...state.closed]);
  },
  true
);

$('search').addEventListener('input', (e) => {
  state.search = e.target.value.trim().toLowerCase();
  render();
});

$('page-theme').addEventListener('click', () => {
  state.pageTheme = state.pageTheme === 'dark' ? 'light' : 'dark';
  store.set('pageTheme', state.pageTheme);
  render();
});

addEventListener('hashchange', render);

const events = new EventSource('/events');
events.onopen = () => ($('status').textContent = 'Live · watching tokens.json');
events.onerror = () => ($('status').textContent = 'Disconnected. Is npm run preview still running?');
events.onmessage = async () => {
  await refresh();
  $('status').textContent = `Live · updated ${new Date().toLocaleTimeString()}`;
};

render();
refresh().catch((e) => {
  $('banner').hidden = false;
  $('banner').textContent = `Couldn't load tokens: ${e.message}`;
});
