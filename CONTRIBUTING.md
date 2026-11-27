# Contributing to FileForge

Thanks for helping! FileForge aims to be a polished, trustworthy desktop app, so changes
are held to a few simple rules.

## Ground rules

- **Local-first.** No feature may upload files or metadata. Anything that would need a
  network service must be optional, clearly explained and disabled by default.
- **Never destroy data silently.** Outputs must not overwrite existing files, and moves,
  renames and deletions need a preview and a confirmation (and undo where feasible).
- **Honest UI.** Never report success for an operation that failed or was skipped.
- **Security boundaries stay intact.** New IPC must go through `handle()` with a zod schema,
  and any path from the renderer must be authorized with the `AccessRegistry`.

## Getting started

```powershell
npm install
npm run dev
```

See the README for all scripts and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the
pieces fit together.

## Before opening a pull request

```powershell
npm run typecheck
npm test
npm run build
npm run test:e2e
```

All four must pass. Add or update tests with your change: unit tests for service logic in
`tests/`, and an E2E step in `scripts/e2e.mjs` for new user-facing flows.

## Code style

- TypeScript strict mode; no `any` unless unavoidable at a library boundary.
- Processing logic belongs in `electron/services/` and must not import Electron.
- Pure logic shared by UI and main process belongs in `shared/`.
- UI uses the components in `src/components/ui` and the design tokens in
  `src/styles/globals.css` — avoid one-off colours, spacing or font sizes.
- Keep files focused; prefer clear names over comments, and comment the *why*.

## Translations

Copy `src/i18n/en.ts` to a new file (e.g. `de.ts`), translate the values, register it in
`src/i18n/index.ts` and add the language code to `language` in `shared/schemas.ts`.

## Reporting bugs

Please include your Windows version, the FileForge version (About page), the steps to
reproduce and, if possible, a sample file. Remove anything private from sample files first.

## License

By contributing you agree that your contributions are licensed under the MIT License.
