# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [1.2.0] — 2026-11-28

### Changed

- Startup screen redrawn: the FileForge sheet prints itself in dots, like the website, and
  stays up until the app has rendered, so there is one loading screen instead of two.
- First run is now a full-window, four-step setup next to the halftone sheet: welcome, what
  stays on this PC (with the update check switch), theme with previews and default output
  folder, then a list of tasks to start with and their shortcuts. About → "Show the welcome
  screens again" reopens it.
- Home: quick actions show what each one does (PNG → WEBP), space saved leads the activity
  card, and the sidebar's privacy note is a quiet line.
- About credits the author (Lulu68lila, assisted by Claude) and states that the optional
  update check is the app's only connection.

## [1.1.0] — 2026-11-28

### Added

- File Converter categories: **Documents** (DOCX, Markdown, HTML, text → PDF/HTML/text;
  PDF → text or page images), **Data** (CSV, TSV, JSON, Excel) and **Audio & video**
  (MP4, WebM, MKV, GIF, MP3, M4A, WAV, FLAC, OGG via FFmpeg).
- Startup screen with an update check against GitHub Releases. Updates are offered in a
  banner and installed only when you click Install, with the normal installer window
  (checksum-verified; settings and history kept). Check now / turn off in Settings.

### Changed

- Antivirus friendliness: no silent self-installation, no portable self-extracting exe and
  no elevation helper in the installer. These patterns triggered behaviour-based
  antivirus detections (Bitdefender "ATC") during testing; the files themselves scan clean.
- Duplicate Finder handles very large selections (up to 500,000 files), moves files to
  the Recycle Bin six at a time, keeps the action bar above the results, adds "keep the
  shortest path" and a "show all groups" option.
- New Windows app identity (`com.fileforge.desktop`) so the taskbar and notifications show
  the FileForge icon. Installing 1.1.0 over 1.0.x keeps settings and history.

## [1.0.1] — 2026-11-27

### Changed — visual polish (unslop)

- Flat logo without gradient or shine; accent reserved for selection and the primary action.
- No drop shadows on the dark theme; quieter status (dot + word), counts and badges.
- Titles at weight 500, no negative tracking on small text, no trailing periods on captions.
- Home: neutral quick actions with specific hints; recent outputs shown as preview tiles.
- Signature transformation tag (`PNG → WEBP`, `12 MB → 3.1 MB`) in the converter, history and Home.
- Named transitions only; progress bars animate with transform; one easing curve.

### Changed — usability and accessibility pass

- Secondary text contrast raised to WCAG AA (≥ 4.5:1) in both themes.
- Destructive confirmations (Recycle Bin, clear history, reset) now open focused on Cancel.
- PDF page actions are reachable by keyboard; pages can be reordered with Move earlier/later
  buttons as well as drag-and-drop; "Delete page" renamed "Remove from new PDF".
- Arrow-key navigation in segmented controls; keyboard move/resize in the crop editor.
- Toasts pause while hovered or focused; skip-to-content link; card headings form a proper outline.
- Visible labels replace placeholder-only fields in organizer rules and renamer separators.
- Live counts (renamer, organizer, history) are announced to screen readers.
- History: "Clear search and filters" in the no-results state; truncation is stated.
- Home leads with today's activity and recent results; stats show today's figures and issues.
- "Process N images" renamed "Save N edited images".

## [1.0.0] — 2026-11-27

First release.

### Added

- **File Converter** — batch conversion between PNG, JPG, WebP, AVIF, TIFF and GIF with
  quality, lossless and metadata options; combine images into a PDF.
- **PDF Tools** — page grid with drag-and-drop reordering, rotation, deletion and
  extraction; merge; split by single pages, every N pages or custom ranges; lossless
  optimization; document information and previews (PDF.js).
- **Image Tools** — compress, convert, resize, rotate, flip and crop with a live
  before/after compare view, size savings and an EXIF/metadata inspector.
- **Compression** — create ZIP archives from files and folders; inspect and extract
  archives with zip-slip and disk-space protection.
- **Batch Renamer** — nine rule types, live preview, Windows-name validation, conflict
  detection, confirmation and undo.
- **Duplicate Finder** — size + SHA-256 comparison, grouped results, quick selection and
  confirmed moves to the Recycle Bin.
- **File Organizer** — group by type, extension or date plus custom rules, with preview,
  per-file opt-out, confirmation and undo.
- **History** — persistent, searchable log of operations with details, output shortcuts
  and undo.
- **Settings** — themes (dark, light, system), optional Mica, reduced motion, language
  architecture, default output folder, processing, notification and history preferences.
- Home dashboard, command palette, keyboard shortcuts, onboarding, toasts and Windows
  notifications.
- Windows installer (NSIS, per-user) and portable executable.
- Unit/integration tests (Vitest) and an end-to-end test that drives the packaged app.

### Security

- Sandboxed renderer with context isolation, strict CSP and a validated, capability-based
  IPC API; PDF processing isolated in a utility process.
- Hardened after an internal security review: archive extraction can no longer widen file
  access, link-aware checks for not-yet-existing paths, archive entries and organizer
  folders, DNS/WebRTC egress blocked, Electron fuses enabled.
