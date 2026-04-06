# Virtuozo Player

Bibliothèque TypeScript et application web pour charger et jouer des fichiers MusicXML dans le navigateur. Synchronise le rendu de partitions avec la lecture audio via Web Audio et Web MIDI.

## Architecture

Monorepo pnpm avec 3 workspaces :

- `packages/musicxml-player/` — Bibliothèque principale TypeScript (convertisseurs, renderers, moteurs audio)
- `packages/virtuozo-wasm/` — Modules Rust compilés en WebAssembly (synthétiseurs OxiSynth et SFZ)
- `demo/` — Application de démo Astro + React

### Patterns clés

- **Convertisseurs** (`IMIDIConverter`) : MmaConverter, VerovioConverter, VerovioStaticConverter, MuseScoreConverter, FetchConverter
- **Renderers** (`ISheetRenderer`) : VerovioRenderer, MuseScoreRenderer
- **Moteurs audio** : VirtuozoHD (SFZ haute qualité), VirtuozoPerformance (OxiSynth léger), VirtuozoSoundFontFX (SoundFont legacy)
- **Workers/Worklets** : AudioWorklet pour la synthèse temps réel, Web Workers pour le rendu HD

## Stack technique

- **Langages** : TypeScript (strict), Rust (WASM), JavaScript (config)
- **Package manager** : pnpm 9.12.3
- **Build** : esbuild (ESM + CJS), wasm-pack (Rust)
- **Tests** : Vitest + jsdom
- **Lint/Format** : ESLint + Prettier
- **Demo** : Astro 6, React 19, Radix UI, TailwindCSS 4, Nanostores
- **Déploiement** : Docker + Nginx, GitHub Actions → Hostinger VPS via Traefik

## Commandes

Depuis la racine du workspace :

```bash
pnpm dev          # Serveur de dev Astro (localhost:4321)
pnpm build        # Build musicxml-player + demo Astro
pnpm preview      # Preview du build de production
```

Depuis `packages/musicxml-player/` :

```bash
npm run build        # Build complet : lint → ESM → CJS → d.ts + patches
npm run build:wasm   # Build des modules Rust WASM
npm test             # Tests Vitest (environnement jsdom)
npm run test:type    # Vérification de types TypeScript (tsc --noEmit)
```

## Conventions de code

- **Classes** : PascalCase — **Interfaces** : préfixe `I` (ex: `IMIDIConverter`)
- **Fonctions/variables** : camelCase — **Constantes** : UPPER_SNAKE_CASE
- **Params inutilisés** : préfixe `_`
- `@typescript-eslint/no-explicit-any` désactivé
- Prettier : single quotes, trailing commas, bracket same line

## Déploiement

Push sur la branche `deploy-production` → GitHub Actions → Build Docker → Déploiement sur Hostinger VPS. SSL via Traefik + Let's Encrypt. Domaine : `player.virtuozo.io`.
