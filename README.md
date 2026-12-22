# Link Handoff

Open external links from web apps such as Microsoft Teams in your **system default browser**
instead of the browser the app runs in.

> **Status: in development.** The first beta targets **Microsoft Edge on Linux, Windows and macOS**.
> Chrome, Brave, Opera and Firefox are on the [roadmap](#roadmap).

## Why

Microsoft Teams installed as a progressive web app (PWA) from Microsoft Edge opens every link from
a chat message in Edge, even when your default browser is Firefox or Chrome. Link Handoff hands
those links over to the default browser, while navigation that belongs to Teams itself (chats,
channels, meetings, Microsoft sign-in) stays in Edge.

## How it works

```mermaid
flowchart LR
  T[Teams tab or PWA window] -- link opens a new tab --> E[Extension service worker]
  E -- external link? --> H[Native messaging host]
  H -- xdg-open / open / ShellExecute --> B[Default browser]
  E -- close the new tab --> T
```

1. The extension watches for new tabs and windows opened from a configured **source** site.
2. It classifies the target URL: internal to the source, globally excluded, or external.
3. External `http` and `https` links are sent to a small **native messaging host** installed
   for the current user.
4. The host validates the URL and asks the operating system to open it in the default browser.
   The extension then closes the tab Edge had opened.

If the native host is not installed or fails, the link simply opens in Edge as before and the
extension icon shows a `!` badge.

## Installation

Detailed steps will be published with the first beta.

- **Extension:** Microsoft Edge Add-ons (planned), or load `packages/extension/dist` unpacked
  in developer mode.
- **Native host:** a single executable per platform with an installer for the current user
  (no administrator rights):
  - Linux: `~/.config/microsoft-edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json`
  - macOS: `~/Library/Application Support/Microsoft Edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json`
  - Windows: `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\dev.jazzcat.link_handoff`

## Configuration

- **Sources:** sites whose links are handed off. Microsoft Teams is preconfigured
  (`teams.microsoft.com`, `teams.cloud.microsoft`, `teams.live.com`); more can be added, for
  example Outlook on the web.
- **Internal domains:** per source, the domains that stay in the browser (for Teams: Teams itself
  and Microsoft sign-in).
- **Global exceptions:** domains that always stay in the browser.
- **SharePoint and OneDrive files:** open in the default browser (default) or stay in Edge.
- **On/off:** click the extension icon to toggle; an `OFF` badge shows when disabled.

## Permissions and privacy

To be completed with the first beta. The extension requests only `nativeMessaging`,
`webNavigation` and `storage`. There is no telemetry and no network access; the native host logs
locally only, with debug logging off by default.

## Known limitations

- The new Edge tab appears briefly before it is closed.
- Edge may start loading the page before the tab is closed, so single-use links (sign-in or
  password-reset links) can be consumed by Edge.
- Links that navigate the source tab itself, instead of opening a new tab, are not handed off.

## Troubleshooting

To be completed with the first beta.

## Development

Requirements: Node.js 26 LTS (see `.nvmrc`) and npm 11.

```sh
nvm use
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

| Script                  | Purpose                                 |
| ----------------------- | --------------------------------------- |
| `npm run lint`          | ESLint with type-aware rules            |
| `npm run format`        | Format with Prettier                    |
| `npm run format:check`  | Check formatting                        |
| `npm run typecheck`     | TypeScript type check of all workspaces |
| `npm test`              | Run unit tests                          |
| `npm run test:coverage` | Run tests with coverage thresholds      |
| `npm run build`         | Build the extension and the native host |

Project structure:

```
packages/
  core/          pure logic: URL rules, configuration, protocol
  extension/     Manifest V3 extension: service worker, options page, icon
  native-host/   native messaging host: message codec, URL opener, installer commands
```

Coverage thresholds: `core` 90%, `native-host` 85%, `extension` 80%.

## Release strategy

Development happens on `develop`; `main` receives release-ready versions. Builds for stores are
produced by a manually triggered workflow. Versions follow Semantic Versioning, with
`-beta.N` pre-releases during the beta.

## Roadmap

- Beta: Microsoft Edge on Linux, Windows and macOS.
- Chrome, Brave and Opera support.
- Firefox support (separate manifest).
- Configuration export and import.
- End-to-end tests with Playwright.

## Contributing

Open an issue describing the problem or proposal before sending a pull request. Pull requests
target `develop`, use [Conventional Commits](https://www.conventionalcommits.org/) and must pass
`npm run lint`, `npm run typecheck`, `npm test` and `npm run build`.

## License

[MIT](LICENSE) © 2026 Pawel Jelonek
