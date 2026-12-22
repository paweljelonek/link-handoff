# Link Handoff

Open external links from web apps such as Microsoft Teams in your **system default browser**
instead of the browser the app runs in.

> **Status: beta in preparation: Microsoft Edge on Linux, Windows and macOS.**
> Chrome, Brave, Opera and Firefox are on the [roadmap](#roadmap).

## Why

Microsoft Teams installed as a progressive web app (PWA) from Microsoft Edge opens every link from
a chat message in Edge, even when your default browser is Firefox or Chrome. Link Handoff hands
those links over to the default browser. Navigation that belongs to Teams itself (chats, channels,
meetings) and Microsoft sign-in pages stay in Edge.

## How it works

```mermaid
flowchart LR
  T[Teams tab or PWA window] -- link opens a new tab --> E[Extension service worker]
  E -- external link --> H[Native messaging host]
  H -- xdg-open / open / ShellExecute --> B[Default browser]
  E -- host confirmed: close the new tab --> T
```

1. The extension watches for new tabs and windows opened from a configured **source** site
   (`webNavigation.onCreatedNavigationTarget`). Tabs that open blank and receive their address a
   moment later are followed for up to five seconds.
2. It classifies the target: internal to the source, a global exception, a SharePoint/OneDrive file
   (configurable) or external. Only `http` and `https` links are handed over.
3. External links go to a small **native messaging host** installed for the current user.
4. The host validates the URL again and asks the operating system to open it in the default
   browser, without a shell. Once it confirms, the extension closes the tab Edge had opened.

If the native host is missing or fails, the tab stays open, so the link simply works in Edge, and
the toolbar icon shows a `!` badge.

## Installation

Both parts are needed: the extension and, once per computer, the native host.

### Extension

- **Microsoft Edge Add-ons:** planned for the public beta.
- **Developer mode:** run `npm run build`, open `edge://extensions`, turn on _Developer mode_,
  choose _Load unpacked_ and select `packages/extension/dist`. The extension id is always
  `ijllemnldlcjjdehfbgepcheidlfendp` (fixed by the `key` in the manifest).

### Native host

Download the package for your system from the release artifacts, extract it, run the installer and
restart Edge. No administrator rights are needed; everything is installed for the current user.

| System              | Package                            | Install                                                |
| ------------------- | ---------------------------------- | ------------------------------------------------------ |
| Linux x64           | `link-handoff-host-linux-x64-*`    | `./install.sh`                                         |
| macOS Apple silicon | `link-handoff-host-darwin-arm64-*` | `./install.sh`                                         |
| macOS Intel         | `link-handoff-host-darwin-x64-*`   | `./install.sh`                                         |
| Windows x64         | `link-handoff-host-win32-x64-*`    | `powershell -ExecutionPolicy Bypass -File install.ps1` |

The installer copies the host executable and registers it with Edge:

| System  | Executable                                                         | Registration                                                                                      |
| ------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Linux   | `~/.local/share/link-handoff/bin/link-handoff-host`                | `~/.config/microsoft-edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json`                     |
| macOS   | `~/Library/Application Support/link-handoff/bin/link-handoff-host` | `~/Library/Application Support/Microsoft Edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json` |
| Windows | `%LOCALAPPDATA%\link-handoff\bin\link-handoff-host.exe`            | `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\dev.jazzcat.link_handoff`                      |

The same executable manages the installation:

```sh
link-handoff-host install     # install or reinstall
link-handoff-host update      # replace an existing installation with this executable
link-handoff-host status      # show what is installed and registered
link-handoff-host uninstall   # remove registration and executable (logs are kept)
```

`--extension-id <id>` (repeatable) sets the extensions allowed to call the host; by default these
are the ids in [`config/extension-ids.json`](config/extension-ids.json).

Beta builds are not notarized (macOS) or code-signed (Windows) yet. The macOS installer removes the
download quarantine flag from the executable; the Windows installer unblocks the downloaded file.

## Configuration

Open the options page (right-click the toolbar icon, then _Extension options_).

- **On/off:** click the toolbar icon. When off, the icon is grey with an `OFF` badge.
- **Sources:** sites whose new tabs are inspected. Microsoft Teams is built in
  (`teams.microsoft.com`, `teams.cloud.microsoft`, `teams.live.com` and their subdomains). Add
  others, for example Outlook on the web.
- **Hosts kept in this browser:** per source, link targets that are not handed over. For Teams:
  Teams itself, its content hosts and Microsoft sign-in (`login.microsoftonline.com`,
  `login.live.com`, …).
- **Always keep in this browser:** global exceptions, whatever the source.
- **SharePoint and OneDrive files:** open in the default browser (default) or keep in Edge, which
  is already signed in to Microsoft 365.
- **Detailed native host log:** includes URLs in the host log; off by default.

Host patterns: `example.com` matches only that host; `*.example.com` matches its subdomains but
not `example.com`; `example.com:8443` also requires the port. Letter case, trailing dots and
internationalised names are normalised.

Settings are stored in `chrome.storage.sync`, so they follow your Edge profile when Edge sync is
on.

## Permissions and privacy

| Permission        | Why                                                                                                                                                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `webNavigation`   | Notices new tabs opened from another tab, reads the address of the tab that opened them and follows tabs that open blank. Edge shows this as “Read your browsing history”. Addresses are only compared with your configured sources in memory; nothing is stored. |
| `nativeMessaging` | Sends the link to the local native host, which opens it in the default browser.                                                                                                                                                                                   |
| `storage`         | Keeps your settings (sync storage) and the latest host status (session storage).                                                                                                                                                                                  |

The extension requests no host permissions, injects no content scripts and does not need the
`tabs` permission. Neither the extension nor the host collects telemetry or connects to the
network. The host accepts requests only from the extension ids listed in its manifest
(`allowed_origins`), accepts only `http` and `https` URLs without credentials or control characters,
and logs locally without URLs unless the detailed log is turned on:

- Linux: `~/.local/state/link-handoff/host.log`
- macOS: `~/Library/Logs/link-handoff/host.log`
- Windows: `%LOCALAPPDATA%\link-handoff\logs\host.log`

## Known limitations

- The new Edge tab appears briefly before it is closed.
- Edge starts loading the page before the tab is closed, so the site receives a request from Edge
  too. Single-use links (sign-in or password-reset links) can be used up by Edge.
- Links that navigate the source tab itself, instead of opening a new tab or window, are not
  handed over. Teams opens message links in a new window, so they are handled.
- If Edge itself is the default browser, links reopen in Edge in a new tab. There is no loop: tabs
  opened by the operating system do not come from a source tab.
- If the service worker is stopped while a blank tab waits for its address, that link stays in
  Edge.

## Troubleshooting

- **The icon shows `!`:** hover over it for the reason, then open the options page and click
  _Test connection_.
- **“Native host is not installed”:** run the installer, restart Edge, then
  `link-handoff-host status` to check the registration.
- **“Installed for a different extension id”:** reinstall with
  `link-handoff-host install --extension-id <id shown on edge://extensions>`.
- **Links still open in Edge:** check that the extension is on, that the page is a configured
  source and that the target is not in a list of hosts kept in this browser.
- **More detail:** turn on the detailed native host log and read the log file above; start Edge
  with `--enable-logging=stderr --v=1` to see native messaging errors.
- **macOS blocks the host:** run `xattr -d com.apple.quarantine <executable>` or reinstall with
  `install.sh`.
- **Windows asks for confirmation each time:** run `install.ps1`, which unblocks the executable.

## Development

Requirements: Node.js 26 LTS (see `.nvmrc`) and npm 11.

```sh
nvm use
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```

| Script                 | Purpose                                                              |
| ---------------------- | -------------------------------------------------------------------- |
| `npm run lint`         | ESLint with type-aware rules                                         |
| `npm run format`       | Format with Prettier (`format:check` to only check)                  |
| `npm run typecheck`    | TypeScript type check of all workspaces                              |
| `npm test`             | Unit and integration tests (`test:coverage` with thresholds)         |
| `npm run build`        | Build the extension (`packages/extension/dist`) and host bundle      |
| `npm run package`      | Build and zip the extension for Edge Add-ons into `artifacts/`       |
| `npm run package:host` | Build the host executable for this system and zip it with installers |
| `npm run checksums`    | Write `artifacts/SHA256SUMS.txt`                                     |

Project structure:

```
packages/
  core/          pure logic: host patterns, URL validation, configuration and migrations,
                 navigation classification, native messaging protocol, browser registry
  extension/     Manifest V3 extension: service worker, options page, toolbar icon
  native-host/   native messaging host: frame codec, request handler, URL openers,
                 installer commands, single executable build
installers/      per-OS install and uninstall scripts shipped with the host
scripts/         packaging, checksums, icon and key generation
config/          extension ids allowed to call the host
```

Side effects (`chrome.*`, processes, files, registry) sit behind small interfaces and are injected,
so the logic is tested with fakes. Tests use Vitest with coverage thresholds: `core` 90%,
`native-host` 85%, `extension` 80%. An integration test starts the bundled host as a process and
talks to it over stdin and stdout; CI also builds the single executable on Linux, Windows and macOS
and smoke-tests it.

The native host is built as a Node.js single executable application (`node --build-sea`). Each
target is built on its own operating system; macOS builds are signed ad hoc.

The development extension id comes from the public key in `packages/extension/manifest.json`.
`node scripts/generate-key.mjs` creates a new one (the private key is not kept);
`node scripts/extension-id.mjs` prints the id of the current key.

## Release strategy

Work happens on `develop`; `main` receives versions ready for release. Versions follow Semantic
Versioning, with `-beta.N` pre-releases during the beta. The _Release packages_ workflow is started
by hand: it builds the host for `linux-x64`, `win32-x64`, `darwin-arm64` and `darwin-x64`, packages
the extension and computes SHA-256 checksums, and keeps everything as workflow artifacts. It
publishes nothing. Before the public beta: notarize the macOS executables, sign the Windows
executable, publish to Edge Add-ons and add the store id to `config/extension-ids.json`.

## Roadmap

- Public beta: Microsoft Edge on Linux, Windows and macOS.
- Chrome, Brave and Opera (a new entry in the browser registry each).
- Firefox (separate manifest and host registration).
- Detecting when the calling browser is the default browser.
- Configuration export and import.
- End-to-end tests with Playwright.

## Contributing

Open an issue describing the problem or proposal before sending a pull request. Pull requests
target `develop`, use [Conventional Commits](https://www.conventionalcommits.org/) and must pass
`npm run lint`, `npm run typecheck`, `npm test` and `npm run build`.

## License

[MIT](LICENSE) © 2026 Pawel Jelonek
