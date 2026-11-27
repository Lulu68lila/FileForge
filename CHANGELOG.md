# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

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
