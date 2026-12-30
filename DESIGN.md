# Design System — Gambit Journal

## Mode

**Operate** — Precision, scanability, calm restraint, and consistent component vocabulary across every task screen.

## Typography

- **UI & Headings**: `Be Vietnam Pro`, system-ui, `-apple-system`, sans-serif (optimized for Vietnamese diacritics and compact product labels).
- **Data / Notation / Clocks / Eval**: `JetBrains Mono`, ui-monospace, SFMono-Regular, monospace with `font-variant-numeric: tabular-nums`.
- **Scale**: Fixed `rem` scale suited for Operate surfaces:
  - Page title: `1.5rem` (24px), weight `700`, tracking `-0.02em`
  - Section title: `1.0625rem` (17px), weight `650`
  - Body / UI controls: `0.875rem` (14px)
  - Secondary / labels: `0.8125rem` (13px)
  - Micro metadata / coords: `0.75rem` (12px)
- No fluid `clamp()` display headings, no kicker/eyebrow labels above headings, no gradient text.

## Color System

### Dark Theme (Default) — Tournament Slate

- `--bg-canvas`: `#0f1215`
- `--bg-sidebar`: `#14181d`
- `--bg-surface`: `#191e24`
- `--bg-surface-2`: `#212830`
- `--bg-hover`: `#262e38`
- `--border`: `#2a323c`
- `--border-strong`: `#384350`
- `--text`: `#eef2f6`
- `--text-muted`: `#9aa6b2`
- `--text-subtle`: `#768390`
- `--accent`: `#3fb97c`
- `--accent-hover`: `#4cc98a`
- `--accent-soft`: `rgba(63, 185, 124, 0.14)`
- `--accent-ink`: `#0c1711`
- `--danger`: `#f85149`
- `--danger-soft`: `rgba(248, 81, 73, 0.14)`
- `--warning`: `#e3b341`

### Light Theme — Warm Ivory

- `--bg-canvas`: `#f4f5f2`
- `--bg-sidebar`: `#ebede8`
- `--bg-surface`: `#ffffff`
- `--bg-surface-2`: `#f0f2ee`
- `--bg-hover`: `#e4e8e1`
- `--border`: `#d4d9d0`
- `--border-strong`: `#b9c1b4`
- `--text`: `#18201b`
- `--text-muted`: `#4e5952`
- `--text-subtle`: `#68746c`
- `--accent`: `#1f7a4d`
- `--accent-hover`: `#18633e`
- `--accent-soft`: `rgba(31, 122, 77, 0.11)`
- `--accent-ink`: `#ffffff`
- `--danger`: `#c6332c`
- `--danger-soft`: `rgba(198, 51, 44, 0.1)`
- `--warning`: `#9a6700`

### Board Themes

- `emerald` (default): Light `#e9edcc`, Dark `#648f6e`
- `walnut`: Light `#f0d9b5`, Dark `#b58863`
- `slate`: Light `#dce3ea`, Dark `#6b7f93`
- `midnight`: Light `#cbd5e1`, Dark `#43566e`

### Move Classification Semantics

- `best` (0–15 cp loss): `#3fb97c`
- `good` (16–50 cp loss): `#58a6ff`
- `inaccuracy` (51–100 cp loss): `#e3b341`
- `mistake` (101–250 cp loss): `#f0883e`
- `blunder` (>250 cp loss): `#f85149`

## Layout & Spacing

- Desktop: Fixed `224px` left sidebar + flexible main content area (`max-width: 1280px` centered inside padded canvas).
- Mobile (`<= 900px`): Sticky top header bar with menu toggle + slide-over navigation drawer, single-column stacked workspace.
- Consistent `8px` spacing rhythm (`--space-1` to `--space-6`), radii `6px` (controls), `10px` (panels), `12px` (board frame & dialogs).
- Full borders and tonal surface shifts separate regions; no one-sided accent bars on rounded boxes, no nested card soup.

## Components & Icons

- All UI icons are original inline SVGs (`strokeWidth="1.75"`, `fill="none"`, `stroke="currentColor"`). Zero Unicode emoji/glyph icons.
- Chess pieces are original crisp Staunton-style inline SVGs (`src/ChessPieces.tsx`).
- Interactive controls always define default, hover, focus-visible (`2px solid var(--accent)`), active, and disabled states.
- Motion stays within `140–220ms` ease-out for state feedback only.
