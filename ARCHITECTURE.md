# GitInfoGraphics Architecture

This document describes the architectural principles, component layers, and mathematical layout models governing the GitInfoGraphics engine.

---

## Design Principles

1. **Zero-DOM Headless Decoupling**:
   All core pipeline modules in `packages/*/src/` operate purely on strings, arrays, and plain JavaScript objects. They have no dependency on `window`, `document`, DOM nodes, or browser canvas APIs. This allows identical execution inside:
   - Client-side React SPAs
   - Headless Node.js automation scripts
   - GitHub Actions CI workers
   - Standalone CLI utilities

2. **Deterministic Heuristics Over LLM Non-Determinism**:
   Infographics must update predictably. If a developer edits a single sentence in their README, only the corresponding card should change. GitInfoGraphics uses exact pattern recognition and scoring algorithms rather than generative models for layout and extraction.

3. **Viewport-Aware Reflow, Not Viewport Scaling**:
   Rather than applying CSS `transform: scale()` to shrink desktop graphics into illegibility on mobile screens, GitInfoGraphics generates two independent SVG coordinate systems:
   - **Desktop Layout (`880px`)**: Multi-column grids (up to 4 cols), horizontal Problem-to-Solution flow (`→`), and expansive margins.
   - **Mobile Layout (`400px`)**: Reflowed single-column sections, stacked 2×2 metric blocks, and vertical Problem-to-Solution flow (`↓`).

4. **Scandinavian Minimalist Visual Identity**:
   - Palette: `#FAFAF9` canvas, `#FFFFFF` cards, `#E7E5E4` borders, `#1C1917` graphite typography, `#78716C` muted subtitles.
   - Typography: Proportional hierarchy with clean tracking and contrast (Space Grotesk headers, Plus Jakarta Sans body, Fira Code monospace).
   - Shadows: Subtle 1px vertical elevation (`rgba(0, 0, 0, 0.04)`), replacing heavy colored drop-shadows.

---

## Pipeline Specification

```
Raw Markdown ──► [Stage 1: Parser]
                     │
                     ▼
                 ParsedDoc (Sections, Badges, Tables, Code Blocks)
                     │
                     ▼
                 [Stage 2: Classifier]
                     │
                     ▼
                 Classified Sections (14 Categories)
                     │
                     ▼
                 [Stage 3: Extractors]
                     │
                     ▼
                 Extracted Metrics & Technologies
                     │
                     ▼
                 [Stage 4: Spec Builder]
                     │
                     ▼
                 InfographicSpec (Structured Layout JSON)
                     │
                     ▼
                 [Stage 5: SVG Renderer]
                     │
                     ├──► Desktop SVG (880px viewBox)
                     └──► Mobile SVG (400px viewBox)
```

### Stage 1: Defensive Parser (`packages/parser/src/parser.ts`)
- **Block-Level HTML Stripping**: Safely filters decorative wrapping tags (`<div>`, `<section>`) while preserving inner markdown text.
- **Memory Protection**: Caps code blocks at 40 lines to guard against pathological repository READMEs.
- **Table Parsing**: Transforms markdown pipe tables (`| col1 | col2 |`) into structured header and row arrays, capped at 12 rows.
- **Indentation Tracking**: Preserves list hierarchies and depth for bullet nesting.

### Stage 2: Section Classifier (`packages/parser/src/classifier.ts`)
Classifies sections into one of 14 semantic types:
`problem`, `solution`, `features`, `tech-stack`, `getting-started`, `architecture`, `api`, `usage`, `contributing`, `roadmap`, `metrics`, `security`, `testing`, `license`.

Scoring heuristic:
```
Score(section, type) =
    (PatternMatches(text) * 2)
  + (TitleMatch(title) * 4)
  + RelativePositionBoost(relPosition, type)
  + StructuralDensityBoost(listRatio, codeBlocks, tables)
  + ExactTitleBoost(title)
  - GenericTitleDampener(title)
```

### Stage 3: Feature & Metric Extractors (`packages/analyzer/src/extractors.ts`)
- **Metrics**: 14 regex extractors mining percentages (uptime, coverage), scale metrics (k/M/B counts for users, stars, downloads), latencies (ms, minutes), multipliers (faster, speedup), and version numbers.
- **Badge Mining**: Extracts shields.io badges from `doc.badges` to infer metrics even when absent from body text.
- **Tech Stack Extraction**: Scans `package.json` dependency declarations, `requirements.txt`/`Pipfile` lines, Dockerfile `FROM` instructions, and backticked code extensions (`.ts`, `.rs`, `.py`, `.go`).

### Stage 4: Spec Builder (`packages/analyzer/src/specBuilder.ts`)
Transforms parsed data into a structured `InfographicSpec` schema:
- Pairs Problem and Solution sections into a coordinated dual card.
- Sets feature columns dynamically based on item counts.
- Integrates live GitHub metadata (stars, forks, open issues, language, topics) when connected.
- Provides fallback cards for sparse documents to ensure a balanced graphic.

### Stage 5: Dynamic Vector Renderer (`packages/renderer/src/renderer.ts`)
- **Dynamic Box Sizing**: Computes SVG container heights on-the-fly based on text wrapping lines:
  ```
  CardHeight = BasePadding + (WrappedLines * LineHeight)
  ```
- **Coordinate Math**: Calculates running Y-offsets with adaptive inter-section gaps (24px to 32px) depending on section density.
- **XML Entity Sanitization**: Escapes all user strings through `esc()` to prevent XML/SVG injection.
- **W3C SVG Accessibility**: Generates semantic `role="img"`, `role="region"`, `aria-labelledby`, and `<desc id="desc-infographic">` tags for complete screen-reader compatibility.
- **Deterministic QR Generation (`packages/renderer/src/qr.ts`)**: Generates scalable vector QR codes directly in the footer linking to repository or custom URLs without external APIs.

---

## Storage, Export, and UI Subsystems

### Canvas Exporter (`src/export/CanvasExporter.ts`)
- Provides multi-format canvas presets:
  - GitHub README Desktop (880px)
  - GitHub README Mobile (400px)
  - Twitter/X Post (1200×675)
  - LinkedIn Post (1080×1080)
  - Instagram Story (1080×1920)
  - GitHub Social Preview (1280×640)
- Supports vector SVG download and high-density Retina PNG rasterization (@2x canvas) with client-side zero-server rendering.

### Theme Engine (`src/renderer/themes/ThemeManager.ts`)
- Declarative theme configurations: Scandi Minimal (default), Midnight, Daylight, Ember, and Forest.
- Strict WCAG AA contrast validation, color palette definitions, and instant real-time theme switching without re-parsing.

### Local Project Storage (`src/storage/ProjectStorage.ts`)
- Manages isolated project records with serialized markdown source, settings (theme, format, custom overrides), and generation history (last 20 generations).
- Safe fallback to in-memory store in non-browser or storage-restricted environments.

### Keyboard Shortcuts (`src/ui/KeyboardShortcuts.ts`)
- Global shortcut dispatch system with input field focus detection (`input`, `textarea`, `contenteditable`) to prevent hotkey collisions during editing.
- Built-in shortcuts for export (`Ctrl+S`, `Ctrl+Shift+P`), view toggle (`Ctrl+M`), theme switching (`Ctrl+T`), and help modal (`Ctrl+Shift+?`).

---

## Directory & Monorepo Structure

```
├── .github/
│   └── workflows/
│       ├── ci.yml               # Automated CI (lint, test, build)
│       ├── deploy.yml           # GitHub Pages deployment
│       ├── ccc.yml              # Context Compiler automation
│       └── publish.yml          # Automated NPM publishing with provenance
├── packages/                    # Decoupled Standalone Zero-DOM Core Modules
│   ├── parser/                  # @gitinfographics/parser
│   │   ├── src/                 # Markdown parser, section classifier, text cleaning
│   │   ├── dist/                # Bundled ESM, CJS, and TypeScript .d.ts
│   │   ├── package.json         # Standalone package definition
│   │   └── README.md
│   ├── analyzer/                # @gitinfographics/analyzer
│   │   ├── src/                 # Metric/tech extractors, plugin registry, spec builder
│   │   ├── dist/                # Bundled ESM, CJS, and TypeScript .d.ts
│   │   ├── package.json         # Standalone package definition
│   │   └── README.md
│   ├── renderer/                # @gitinfographics/renderer
│   │   ├── src/                 # Scandinavian SVG engine, reflow, themes, QR, WCAG audit
│   │   ├── dist/                # Bundled ESM, CJS, and TypeScript .d.ts
│   │   ├── package.json         # Standalone package definition
│   │   └── README.md
│   └── cli/                     # gitinfographics (npm CLI, bundles the three packages)
│       ├── src/                 # cli.ts (commands) and bin.ts (entry point)
│       ├── dist/bin.js          # Single dependency-free bundle with shebang
│       └── package.json
├── action.yml                   # Reusable composite GitHub Action (uses: benneberg/gitinfographics@v1)
├── brand/                       # Logo sources and exports (generated by scripts/build-brand.mjs)
├── test/                        # Golden-file (determinism) and security regression tests
├── scripts/
│   ├── build-package.mjs        # Per-package bundler & d.ts generator
│   ├── build-all-packages.mjs   # Monorepo build coordinator
│   ├── build-cli.mjs            # Bundles the CLI with esbuild
│   ├── build-brand.mjs          # Generates logo SVGs, favicons, PWA icons and the social preview
│   ├── smoke-test.mjs           # Installs packed tarballs into an empty project and runs them
│   └── verify-packages.mjs      # Pre-publish tarball & packaging verifier
├── public/                      # Static assets (manifest, icons)
├── src/
│   ├── components/              # UI layer (React 19 + Tailwind CSS)
│   │   ├── InfographicCanvas.tsx # Dual-viewport interactive renderer & exporter
│   │   ├── MarkdownEditor.tsx   # Markdown input with live debouncing
│   │   ├── SectionControls.tsx  # Interactive variant & toggle controls
│   │   ├── ArchitectureModal.tsx# Visual pipeline documentation modal
│   │   ├── WorkflowModal.tsx    # GitHub Actions workflow generator
│   │   ├── ProjectsModal.tsx    # Project management and generation history modal
│   │   ├── ShareModal.tsx       # Shareable URLs, HTML iframe & markdown embed snippets
│   │   ├── ShortcutsModal.tsx   # Keyboard shortcuts cheat sheet modal
│   │   ├── InfoModal.tsx        # Comprehensive user manual & FAQ modal
│   │   └── Header.tsx           # GitHub repo import & actions toolbar
│   ├── engine/                  # App-only engine modules (the core lives in packages/)
│   │   ├── index.ts             # Barrel: re-exports the three packages plus the modules below
│   │   ├── github.ts            # GitHub REST API client & rate-limit handler
│   │   ├── workflowTemplate.ts  # GitHub Actions workflow templates (use the published CLI/action)
│   │   ├── templates.ts         # Template gallery and custom templates
│   │   ├── templateSchema.ts    # Template JSON validation
│   │   ├── sync.ts              # Multi-tab sync (BroadcastChannel)
│   │   └── samples.ts           # Sample READMEs
│   ├── export/                  # Canvas & format export subsystems
│   ├── storage/                 # Project persistence & generation history
│   ├── ui/                      # Interaction managers
│   ├── App.tsx                  # Studio coordinator
│   └── main.tsx                 # React entry point
├── package.json                 # Monorepo root configuration & scripts
├── TODO.md                      # Feature backlog & migration tracking
└── README.md                    # Project overview & quickstart
```
