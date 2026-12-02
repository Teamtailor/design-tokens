# Teamtailor Design tokens

Repository for converting Figma design tokens into readable format for Tailwind to be used in all Teamtailor apps.

## Install

```
yarn add -D @teamtailor/design-tokens
```

## Usage

### Tailwind v4

Import the generated `@theme` block after Tailwind's own theme. It adds the spectrum (`bg-zinc-100`) and the functional colours (`bg-neutral`, `text-icon-success`, `border-neutral-medium`, `outline-focus`, `shadow-canvas`).

```css
@import 'tailwindcss/theme.css' layer(theme);
@import '@teamtailor/design-tokens/src/output/tailwind-theme.css';
```

The functional colours point at variables, so the theme files below are still needed at runtime, and `colors-spectrum.css` if your own CSS uses `var(--color-zinc-100)` and similar.

#### Deprecated `-1000` steps

Every ramp except stone, pink, citron and zinc now uses Tailwind's default colours and ends at `950`. Until apps have moved over, these ramps still have a deprecated `1000` (for example `bg-red-1000`) with the same value as `950`. Use `950` instead; the `1000` steps will be removed.

### Tailwind v3

To use this inside your Tailwind config you should import the relevant config into `tailwind.config.js` inside your project and override the theme conf for that setting.

#### Example

```javascript
// tailwind.config.js
const { tokenColors, themeColors } = require("@teamtailor/design-tokens")

module.exports = {
  // ...
  theme: {
    colors: {
      ...tokenColors,
    },
    extend: {
      backgroundColor: {
        ...themeColors.background,
      },
      textColor: {
        ...themeColors.text,
        icon: {
          ...themeColors.icon,
        },
      },
      borderColor: {
        ...themeColors.border,
      },
    },
  },
};
```

### Themes

Make sure to import the specific theme css files to be able to use functional color names.

Css files are located here and are apply by using `.theme-light` or `.theme-dark`, on a wrapper.

```
@teamtailor/design-tokens/src/output/theme-light.css';
@teamtailor/design-tokens/src/output/theme-dark.css';
```

## Preview tokens locally

```
npm install
npm run preview
```

Open http://localhost:4400. The page updates every time you save `tokens.json`, so you can check a change before pushing it:

- **Spectrum**: every ramp with its OKLCH lightness and chroma curve, and which theme tokens use each step
- **Themes**: every functional token in light and dark side by side, with contrast against the canvas
- **Contrast**: WCAG 2 contrast for any foreground group on any background group, per theme
- **Changes**: what differs from `HEAD`, with contrast before and after. Use `npm run preview -- --base origin/main` to compare with another revision

The preview only reads `tokens.json`. It doesn't write to `src/output` or `dist/output`.

## Change colors

1. Create a branch and make changes in `tokens.json`. Check them with `npm run preview`
2. Push it. GitHub Actions regenerates `src/output` and `dist/output` and commits them to your branch (or run `npm install && npm run build` yourself)
3. Create a PR. Merging bumps the version and publishes the package
4. Update package.json in your repo with the new version
