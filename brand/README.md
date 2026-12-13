# GitInfoGraphics brand

The mark is three bars and a trend line with nodes, ending in an orange dot. The dot doubles as the "i" of "Info", which is why "Info" is orange in the wordmark.

## Files

| File | Use |
| --- | --- |
| `icon.svg` | The main mark on a navy tile. App icon, README, social, docs (48 px and up). |
| `favicon.svg` | Simplified mark (no line or nodes) for sizes below about 32 px: browser tabs, favicons. |
| `icon-fullbleed.svg` | Square without rounded corners, for places that crop the image themselves (apple-touch icon, org and npm avatars). |
| `icon-maskable.svg` | Full-bleed with extra safe-zone padding, for PWA maskable icons. |
| `logo-light.svg` | Mark and wordmark for light backgrounds. |
| `logo-dark.svg` | Mark and wordmark for dark backgrounds. |
| `avatar-512.png` | Upload as the npm organization and GitHub organization avatar. |
| `social-preview.png` | 1280x640. Upload in the repository's Settings, under Social preview. |

## Colors

| Name | Hex | Use |
| --- | --- | --- |
| Navy | `#141923` | Tile, wordmark text on light |
| Orange | `#FF5533` | The single accent: bars, dot, "Info" |
| Off-white | `#F7F9FC` | Left bar, line, wordmark text on dark |

Orange on off-white is only about 3:1 contrast. That is fine for the logo and large headings, but do not use it for small body text. On navy it is about 5.5:1.

## Rules

- Keep the mark on its tile. The tile is what keeps it visible on both light and dark pages.
- Below about 32 px use `favicon.svg`, not `icon.svg`.
- Do not recolor, stretch, add gradients or shadows, or change the proportions of the lockup.
- Leave clear space around the logo of at least the width of one bar.
- Do not add a tagline to the logo itself.

## Regenerating

Everything here is generated, so edit the script and not the output:

```bash
npm run brand
```

This rebuilds the files in this folder and the icons in `public/` from `scripts/build-brand.mjs`. Text is converted to outlines (Plus Jakarta Sans), so the SVGs look the same everywhere. The social preview includes a thumbnail of `docs/infographic-mobile.svg`, so regenerate the infographics first if the README changed.
