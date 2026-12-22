# Link Handoff

Opens links from Microsoft Teams (and other web apps) running in Microsoft Edge in your **default
browser** instead. Works on Linux, Windows and macOS. Status: 0.1.0, ready-made packages for Linux
only for now.

## Why this exists

There is no native Microsoft Teams app for Linux. There are a few alternatives, but they are not
quite the same thing, so in practice you end up using Teams in the browser. And Teams runs most
reliably in Microsoft Edge. Funny how that works. 🙂

Edge is not my everyday browser, though. I prefer one that doesn't keep quite such a close eye on
me. 🕵️ So every link someone sent me in Teams opened in Edge, again and again. I wanted those links
to open in my own browser, and that is how this extension came about.

## Install

1. **Extension:** from Edge Add-ons (planned). Until then, extract the extension zip from
   [Releases](https://github.com/paweljelonek/link-handoff/releases) and load the folder with
   **Load unpacked** in `edge://extensions` (developer mode on).
2. **Helper program**, once per computer: download the zip for your system from Releases (or build
   it with `npm run package:host`), extract it and run
   `./install.sh` (Linux, macOS) or `powershell -ExecutionPolicy Bypass -File install.ps1`
   (Windows). Restart Edge.

Edge extensions cannot start programs, so a small helper (about 3 MB, no window, nothing running in
the background) opens the link for them. Edge starts it only for that one link. It is installed for
the current user without administrator rights. `link-handoff-host status` shows the installation
and `link-handoff-host uninstall` removes it.

## Use

Click the toolbar icon to turn it on or off. The options page sets which sites are sources and
which links stay in Edge. Teams' own pages and Microsoft sign-in always stay in Edge. A `!` on the
icon means the helper is missing or failing; the options page explains why.

## Privacy

No telemetry and no network access. The extension asks only for `webNavigation`,
`nativeMessaging` and `storage`. The helper opens only `http` and `https` links, only for this
extension, and logs locally without URLs.

## Development

Requirements: Node.js 26 and Go (the exact Go version is downloaded automatically).

```sh
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```

`packages/` holds the extension and its logic (TypeScript), `native-host/` the helper (Go),
`testdata/` the cases both are tested against, and `installers/` the install scripts.

## License

[MIT](LICENSE) © 2026 Pawel Jelonek
