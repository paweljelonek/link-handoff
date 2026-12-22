# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-22

### Added

- Microsoft Edge extension (Manifest V3) that hands external links opened from configured sources
  over to the system default browser, with Microsoft Teams built in.
- Per-source hosts kept in the browser, global exceptions and a setting for SharePoint and OneDrive
  file links (default browser by default).
- Toolbar icon that toggles the extension and shows `OFF` or a `!` badge for native host problems.
- Options page with native host status, connection test and per-OS install steps.
- Native messaging host for Linux, Windows and macOS, written in Go (about 3 MB per system), that
  validates URLs and opens them without a shell; one executable with install, update, uninstall and
  status commands.
- Installer scripts per OS, packaging scripts with SHA-256 checksums, CI and a manual release
  workflow that builds the Linux helper by default and publishes a GitHub Release from a tag.

[Unreleased]: https://github.com/paweljelonek/link-handoff/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/paweljelonek/link-handoff/releases/tag/v0.1.0
