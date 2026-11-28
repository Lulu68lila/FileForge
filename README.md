<p align="center">
  <img src="build/icon.png" width="96" alt="FileForge logo" />
</p>

<h1 align="center">FileForge</h1>

<p align="center">
  Everyday file tools in one fast, private Windows app.<br />
  Convert · Compress · Merge &amp; split PDFs · Rename · De-duplicate · Organize
</p>

<p align="center">
  Free and open source (MIT) · Works offline · No account, no ads, no telemetry
</p>

<p align="center">
  <a href="https://lulu68lila.github.io/FileForge/"><strong>Website</strong></a> ·
  <a href="https://github.com/Lulu68lila/FileForge/releases/latest"><strong>Download</strong></a>
</p>

![FileForge home screen](docs/screenshots/home.png)

## Why FileForge

Most people juggle several small utilities for routine file chores. FileForge puts the
common ones into a single, carefully designed desktop app that runs entirely on your PC.
Files are never uploaded anywhere, existing files are never overwritten, and anything
destructive asks first.

## Features

| Module | What it does |
| --- | --- |
| **File Converter** | Four categories. **Images:** PNG, JPG, WebP, AVIF, TIFF and GIF in any direction, with quality, lossless and metadata options, or combined into one PDF. **Documents:** Word (.docx), Markdown, HTML and text to PDF, HTML or text; PDF to text or to page images (PNG/JPG). **Data:** CSV, TSV, JSON and Excel (.xlsx) between each other. **Audio & video:** MP4, WebM, MKV, GIF, MP3, M4A, WAV, FLAC and OGG with FFmpeg, including extracting the soundtrack of a video. |
| **PDF Tools** | Visual page grid (PDF.js) to reorder by drag-and-drop, rotate, delete and extract pages. Merge documents in any order, split into single pages / every N pages / custom ranges, lossless structural optimization, and document information. |
| **Image Tools** | Compress, convert, resize (percent, fit, fill), rotate/flip and crop (free or fixed ratio) with a live before/after compare slider, original vs. result size and savings %. EXIF/metadata inspector. Settings apply to a whole batch. |
| **Compression** | Create ZIP archives from files and folders (store → maximum compression), inspect archive contents and extract safely (protection against path traversal, size checks, no overwrites). |
| **Batch Renamer** | Rule pipeline: prefix, suffix, find & replace (with regex), remove characters, numbering, dates, capitalization, custom patterns (`{name}_{n:3}`) and extension changes. Live before/after table, Windows-name validation, conflict detection, confirmation and undo. |
| **Duplicate Finder** | Scans folders recursively, compares sizes, then SHA-256 hashes of full contents. Grouped results, one-click selection across all groups (keep oldest, newest or shortest path), and moves only confirmed copies to the Recycle Bin, several at a time and in batches of any size — never every copy of a file. |
| **File Organizer** | Sort a folder's files into sub-folders by type, extension, modified or created date, plus your own rules ("name contains *invoice* → Finance/Invoices"). Full preview with per-file opt-out, confirmation and undo. |
| **History** | Every operation is recorded locally with inputs, outputs, status, duration and errors. Search, filter, open output folders, undo renames/organizations, clear. Persists across restarts. |
| **Settings** | Dark / light / system theme, optional Windows 11 Mica material, reduced motion, language (English; translation-ready), default output folder, remembered folders, conflict policy, default quality, metadata, parallelism, notifications and history limits. |

Also included: command palette (<kbd>Ctrl</kbd>+<kbd>K</kbd>), keyboard shortcuts
(<kbd>F1</kbd> lists them), first-run onboarding, drag-and-drop everywhere, background
processing with progress and cancellation, toasts and Windows notifications.

## Screenshots

| | |
| --- | --- |
| ![Image Tools](docs/screenshots/image-tools.png) | ![PDF page organizer](docs/screenshots/pdf-pages.png) |
| ![Batch Renamer](docs/screenshots/renamer.png) | ![Duplicate Finder](docs/screenshots/duplicates.png) |
| ![File Organizer](docs/screenshots/organizer.png) | ![Light theme](docs/screenshots/home-light.png) |

All screenshots are captured automatically from the real application by the end-to-end
test (`E2E_SCREENSHOTS=docs/screenshots npm run test:e2e`).

## Installation

Download one of the builds from the releases page:

- **`FileForge-Setup-<version>.exe`** — installer. Per-user install (no administrator
  rights needed), lets you choose the folder, adds Start-menu and desktop shortcuts and an
  uninstaller.

Requirements: Windows 10 or 11, 64-bit. No Node.js or other runtime is needed.

> The builds are not code-signed, so Windows SmartScreen may show "Windows protected your
> PC" the first time. Choose **More info → Run anyway** if you trust the source.

## Updates

The installed version shows a short startup screen and checks
[GitHub Releases](https://github.com/Lulu68lila/FileForge/releases) for a newer version.
It never installs anything on its own: when an update exists, a banner offers it, and
only after you click **Install update** is it downloaded, its SHA-512 checksum verified
and the normal installer opened. Settings and history are kept. Offline or failed checks
never block startup. **Settings → Updates** has a *Check now* button and an on/off switch.

## Privacy

FileForge is local-first by design:

- Your files never leave the PC. The only network request is the optional update check
  to GitHub (no data about you or your files is sent). The app window itself loads no
  remote content, blocks all `http(s)`/`ws(s)` requests, and DNS is disabled for every
  other host. Everything works offline.
- No account, no advertising, no telemetry, no crash reporting.
- Settings and history are JSON files in `%APPDATA%\FileForge` and can be cleared from
  the app. Uninstalling keeps them unless you delete that folder.
- The only outbound action is opening the project website / license in your browser when
  you click those links on the About page.

## Security model

- Renderer runs with `contextIsolation`, `sandbox` and no Node integration; a strict
  Content-Security-Policy is applied; navigation, new windows, webviews and permission
  requests are blocked.
- The renderer only sees a narrow typed API (`window.fileforge`). Every IPC call is
  validated with zod schemas, unknown keys are rejected, and calls from any other frame
  are refused.
- **Capability-based file access:** the UI can only act on files and folders you picked in
  a native dialog or dropped onto the window (drop paths are resolved from genuine `File`
  objects in the preload script). Paths are normalized, device-namespace paths are
  rejected, and containment is checked both lexically and on the real path so junctions
  cannot escape a granted folder (also for paths that don't exist yet). Being allowed to
  save new files next to a picked file never grants access to the rest of that folder, and
  archives are only extracted loose into a folder you picked yourself.
- Outputs are written to a temporary file and committed atomically; existing files are
  never overwritten (numbered names or skip, your choice).
- CPU-heavy PDF work runs in a separate utility process, so a malformed PDF cannot freeze
  or crash the app. Encrypted PDFs and ZIPs are detected and reported, not processed.
- No shell commands are executed. Opening folders uses the OS shell only for plain
  directories.
- Electron fuses disable `ELECTRON_RUN_AS_NODE` and `NODE_OPTIONS`, enforce asar integrity
  and loading the app only from its archive.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for details.

## Development

Prerequisites: Node.js 22 or newer (developed with Node 26) and npm, on Windows 10/11.

```powershell
npm install
node node_modules/electron/install.js   # downloads the Electron binary if npm skipped it
npm run dev                             # start with hot reload
```

| Script | Purpose |
| --- | --- |
| `npm run dev` | Run the app in development mode (Vite dev server + Electron). |
| `npm run build` | Production build of main, preload and renderer into `out/`. |
| `npm run typecheck` | TypeScript checks for the Node and web projects. |
| `npm test` | Unit and integration tests (Vitest) for services, security, stores and jobs. |
| `npm run test:e2e` | End-to-end test that drives the real app (needs `npm run build` first). Set `FILEFORGE_EXE` to test a packaged build. |
| `npm run icons` | Regenerate the icon set from `assets/logo.svg`. |
| `npm run dist` | Build the Windows installer into `release/`. |
| `.\scripts\package-win.ps1` | Same as `dist`, but works from very long project paths (uses a temporary drive letter). Add `-Publish` with `GH_TOKEN` set to publish a GitHub release that installed copies update to. |
| `npm run dist:dir` | Build an unpacked app (`release/win-unpacked`) for quick testing. |

### Building the Windows executables

```powershell
npm run dist
```

Outputs in `release/`:

- `FileForge-Setup-1.0.0.exe` (NSIS installer)
- `win-unpacked/FileForge.exe`

> NSIS cannot read paths longer than 260 characters. If the project lives in a very deep
> folder, the installer step fails with *"!include: could not open file"*. Build from a
> short path, e.g. map the folder to a drive letter first: `subst R: .` then
> `cd R:\` and `npm run dist` (remove the mapping afterwards with `subst R: /D`).

## Technology

Electron 45 · React 19 · TypeScript · Vite (electron-vite) · Tailwind CSS 4 · Zustand ·
React Router · Framer Motion · Lucide · sharp (libvips) · pdf-lib · PDF.js · yazl/yauzl ·
zod · Vitest · Playwright (E2E) · electron-builder.

## Project structure

```
electron/
  main/        app lifecycle, window, protocols, IPC, security, jobs, stores, PDF worker
  preload/     the contextBridge API exposed as window.fileforge
  services/    processing logic (images, PDF, ZIP, rename, duplicates, organizer) — no Electron imports
shared/        zod schemas, types, pure rename/organizer/page-range logic used on both sides
src/           React renderer: components, modules (one per tool), pages, stores, i18n
tests/         Vitest suites;  scripts/e2e.mjs  end-to-end test
build/         icons used by electron-builder;  docs/  architecture notes and screenshots
```

## Known limitations

- PDF compression is lossless restructuring; it does not re-encode embedded images, so
  scanned PDFs often shrink little (FileForge keeps the original when no saving is possible).
- Password-protected PDFs and ZIP archives cannot be processed.
- Merging PDFs does not carry over bookmarks or form fields.
- HEIC, BMP, RAW and SVG images are not supported as input.
- Word to PDF keeps text, headings, lists, tables and images but simplifies complex
  layouts (columns, text boxes, headers and footers). Legacy .doc files are not supported.
- Audio and video conversion uses a bundled FFmpeg build (GPL-3.0), which makes the
  installer about 80 MB larger.
- Cancellation stops between files; a single very large file finishes its current step.
- Only English is translated so far (the i18n structure is in place). Module copy has not
  all been moved into the translation dictionary yet.
- Builds are not code-signed.

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

<table>
  <tr>
    <td align="center"><a href="https://github.com/Lulu68lila"><img src="https://avatars.githubusercontent.com/u/159470947?v=4&s=120" width="72" alt="Lulu68lila" /><br /><b>Lulu68lila</b></a><br />Created and developed</td>
    <td align="center"><a href="https://github.com/claude"><img src="https://avatars.githubusercontent.com/u/81847?v=4&s=120" width="72" alt="Claude" /><br /><b>Claude</b></a><br />Assisted by</td>
  </tr>
</table>

- **Created and developed by [Lulu68lila](https://github.com/Lulu68lila)** — idea, design,
  testing on real files and fixing many bugs in the app.
- **Assisted by [Claude](https://github.com/claude)** (Anthropic) — helped write the code, tests,
  documentation and website.
- Built on open source: Electron, React, TypeScript, Vite, Tailwind CSS, sharp (libvips),
  pdf-lib, PDF.js, FFmpeg (GPL-3.0), mammoth, ExcelJS, marked, yazl/yauzl, zod, Lucide,
  Framer Motion, Zustand and electron-updater. Thanks to all their authors.

## License

[MIT](LICENSE) © FileForge contributors
