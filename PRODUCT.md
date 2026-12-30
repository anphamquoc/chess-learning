# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

A single personal chess player who plays, analyzes, trains tactics, studies openings, and tracks long-term improvement locally in the browser (desktop and mobile).

## Product Purpose

**Gambit Journal** is an original, local-first personal chess studio centered on the improvement loop:

**Play -> Analyze -> Detect Weaknesses -> Personalized Training -> Review & Improve**

Success means the player can sit down, play Stockfish or a local opponent with a crisp, responsive board, immediately analyze completed games with Stockfish to classify mistakes, drill tactical weaknesses, and keep all data safely on-device (with optional cloud backup and AI coaching).

## Positioning

Local-first, single-user chess workbench with zero accounts, ads, or subscriptions required. Real chess rules are validated deterministically by `chess.js`, engine calculations run locally via Stockfish WebAssembly in a Web Worker, and optional AI coaching only explains verified engine results.

## Operating Context

- Desktop and mobile browsers, including offline PWA sessions after downloading the engine.
- Vietnamese (`vi`) is the primary UI language, with an English (`en`) switch in Settings.
- Dark mode is the default viewing environment for extended board focus, with a Light mode switch in Settings.

## Capabilities and Constraints

- Confirmed stack: React 19, TypeScript (strict), Vite 8, `chess.js`, `stockfish` WASM Worker, IndexedDB + `localStorage`, Vitest, Playwright.
- Zero unlicensed third-party artwork or assets; all icons and Staunton-style chess pieces are original inline SVGs.
- No mock data in production: dashboards and statistics derive solely from real persisted games, puzzle attempts, and cached engine reviews.
- All visible controls must be functional; unfinished P1/P2 spec modules are deferred rather than stubbed.
- Internal accuracy, move classification, and Elo labels are documented estimates, not official ratings or proprietary third-party metrics.
- AI API keys remain server-side (`/api/coach`, `/api/sync`).

## Brand Commitments

- Name: **Gambit Journal**
- Voice: Concise, direct, focused on chess clarity. No marketing fluff.

## Product Principles

1. **Board first**: Give the chessboard maximum clarity, contrast, and interaction fidelity (click, drag-and-drop, keyboard, arrows).
2. **Evidence before claims**: Engine scores, accuracy estimates, and weakness stats come strictly from real local data and Stockfish output.
3. **Calm precision**: Restraint in color, motion, and typography so the player stays in flow.
4. **Offline resilience**: Everything core works without network access; cloud sync and AI coach are clearly optional.
