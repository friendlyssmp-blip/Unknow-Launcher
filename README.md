<p align="center">
  <img src="docs/app-icon.png" width="96" alt="Unknow Launcher icon" />
</p>

<p align="center">
  <img src="logos/unknow_launcher.png" width="460" alt="Unknow Launcher" />
</p>

# Unknow Launcher

A polished, ad-free Minecraft Java Edition launcher for Windows built with Electron, React, TypeScript and Vite.
It combines instance management, automatic Java provisioning, CurseForge + Modrinth mod browsing, modpacks,
server launching, skins, backups and automatic updates in one dark, modern interface.

> **No ads, no telemetry, no bundled software.** Everything is stored locally in `%APPDATA%\UnknowLauncher`.

---

## Screenshots

![Unknow Launcher home dashboard](docs/home.png)

The Home dashboard shows Continue Playing, quick stats, popular CurseForge/Modrinth modpacks and the Minecraft
news feed. Additional screenshots for instances, content management and browsing will be added to `docs/`.

---

## Features

### Instances

- Create, duplicate, rename, group, delete and import instances.
- **Groups panel**: name, color, emoji icon and optional animated banner per group; assign any instance to one or
  more groups with checkboxes, search inside the panel, reorder groups and delete them without touching instances.
- Collapsible groups with instance counts, quick group filter chips, grid/list views, search and sorting.
- Instance icons and banners accept PNG, JPG, animated GIF and animated WebP (max 12 MB, validated in the main
  process). Animated banners pause when the window is unfocused, and Settings → Appearance can keep them paused or
  play them only on hover. Window/taskbar icons are always static.
- Per-instance settings: Java path, RAM sliders, JVM args, resolution, fullscreen, environment variables,
  pre/post-launch commands and auto-join server.
- Change Minecraft version and mod loader for an existing instance.
- Repair/verify game files, open the instance folder, export to `.mrpack` or a CurseForge zip.
- Import from CurseForge zip, `.mrpack`, Prism/MultiMC or an exported Unknow instance.
- Instance folders are named after the instance (`TEST` → `instances/TEST`), with ` (2)` suffixes for
  collisions; renaming moves the folder and old id-named folders migrate on startup.
- Playtime and last-played tracking.

### Minecraft and loaders

- Mojang version manifest with releases, snapshots and legacy versions.
- Client jar, libraries, native extraction, asset index and objects downloaded with SHA1 verification.
- Parallel downloads with resume support, retries and a configurable queue (Settings → Downloads, 1–10 at once, default 3).
- Vanilla, Fabric, Quilt, Forge and NeoForge installed automatically from official meta APIs/installers.
- Fabric on Minecraft 1.13.2 and older transparently uses Fabric's Legacy branch (the UI still says **Fabric**).
- Version parsing understands both `1.21.x` and the 2026 calendar scheme (`26.1`, `26.2.x`), so Forge and NeoForge
  builds resolve on 26.x too. Loader lookups log the queried URL and how many builds matched to `launcher.log`.
- Loaders with no build for the picked version are flagged before creating the instance, with a suggested
alternative loader instead of a broken instance.
- Starter mods per era: Fabric API + Mod Menu on 1.14+, Legacy Fabric API below that, QFAPI/QSL on Quilt.
- Correct classpath, JVM/game arguments and natives handling.

### Java management

- Detects Java from `JAVA_HOME`, `PATH`, the Windows registry, Program Files, Adoptium, Microsoft, Zulu,
  BellSoft, Corretto and the launcher runtime folder.
- Reads Mojang's `javaVersion` field and verifies the required major version (8/17/21/25).
- Automatically downloads Eclipse Temurin JREs into `%APPDATA%\UnknowLauncher\java` when no compatible runtime is found.
- Global custom Java path and per-instance overrides.

### Accounts

- Microsoft/Xbox device-code sign-in (Xbox Live → XSTS → Minecraft services).
- Multiple accounts, automatic token refresh and account switching.
- Clearly labelled offline accounts for LAN/offline play.
- Skin head avatars and account management in Settings.

### Content: CurseForge + Modrinth

- Unified search for mods, modpacks, resource packs, shaders, data packs and worlds.
- Official CurseForge and Modrinth marks on results, in the provider switcher and in project details.
- Files tab grouped by Minecraft version with collapsible sections, loader chips, “Show beta / alpha”, a
  **Latest compatible** marker and the rest hidden behind “Show all”.
- **Install** picks the newest file matching the destination instance's version and loader, resolves dependencies
  and shows download progress; when no instance is selected a quick picker asks where to install instead of failing.
- Vanilla instances are limited to resource packs, data packs and worlds, in the UI and in the main process.
- Project details with gallery, description, files/changelogs, dependencies and links.
- Instance-aware Add Content browser with removable Minecraft/loader filter chips.
- Dependency resolution, loader/version compatibility filtering and duplicate detection.
- Update checks, Update all, enable/disable via `.jar.disabled`, delete.
- Modpack install from CurseForge `manifest.json` and Modrinth `.mrpack`, import/export and share.
- Import `.mrpack` or CurseForge `.zip` files (also Prism/MultiMC folders) with pack file downloads in the same
  parallel queue, clear errors for corrupt archives and a warning summary when some files fail.
- Discover rows follow the selected Minecraft version and loader filters.

### Logs, worlds, screenshots and servers

- Live game log streaming with error colouring, copy, report, clear and kill-process actions.
- Crash banner with common fixes and popular crash analysis suggestions.
- Worlds list with size, last played, backup, delete and open folder.
- Screenshot gallery with preview, reveal and delete.
- Saved server list with server-list ping (MOTD, players, latency, favicon) and one-click launch-and-join.
- Explore servers: curated public list with live player counts, search, category/version filters and Add to list.

### Skins

- 3D skin preview with `skinview3d` (walks/idles and rotates), including the equipped cape on the character's back.
- Upload/change skin and classic/slim model through the Minecraft services API; the preview switches arm width live.
- Choosing or saving a skin applies it immediately (with an **Undo** action in the toast); there is no separate
  confirmation step.
- Legacy 64x32 skins are converted to 64x64 and HD sheets are resized without smoothing, always re-encoded as
  64x64 RGBA PNG before upload or export, with clear validation errors (format, dimensions, 24 KB limit).
- The 3D scene stays mounted while switching skins or models, so rotation never restarts or jumps.
- Named skin library (save with a name, rename, delete) and **Download skin** to export exactly a 64x64 PNG.
- Offline accounts ship their equipped skin through a small resource pack, applied at every launch.
- Account lists and the sidebar show each account's real skin head instead of initials.

### Extras

- System tray with quick launch for recent instances.
- Discord Rich Presence (set `DISCORD_CLIENT_ID`).
- Instance and world backups (zip), automatic backup before repair.
- Global command palette (`Ctrl+K`), keyboard shortcuts and a downloads drawer.
- Performance RAM suggestions based on system memory and installed mod count.
- Notifications centre (toasts), empty states, skeletons and graceful error handling.
- Automatic updates with Changelog, download progress and Restart & Install.

---

## Tech stack

| Layer     | Technology                                                         |
| --------- | ------------------------------------------------------------------ |
| Shell     | Electron 33                                                        |
| UI        | React 18, TypeScript 5, Vite 6, TailwindCSS 3, lucide-react         |
| State     | Zustand 5                                                          |
| Main      | Node.js, electron-log, AdmZip, electron-updater                    |
| Packaging | electron-builder (NSIS), electron-updater (GitHub Releases)        |
| 3D skins  | skinview3d + three                                                 |

### Architecture

```
src/
  main/        Electron main process: windows, tray, IPC, downloads, Java, game launch,
               authentication, content providers, instances, servers, updater
  preload/     contextBridge API (contextIsolation on, nodeIntegration off)
  renderer/    React UI (pages, components, design system, Zustand store)
  shared/      Types, defaults and the typed IPC API contract
```

Data lives in `%APPDATA%\UnknowLauncher`:

```
settings.json      accounts.json      instances.json
content.json       servers.json       skins.json
instances/<id>/    mods, resourcepacks, shaderpacks, datapacks, saves, screenshots, logs
minecraft/         versions, libraries, assets (shared game files)
java/              automatically downloaded Temurin JREs
cache/             manifests, temporary downloads
logs/              launcher.log
backups/           instance and world backups
```

---

## Requirements

- Windows 10/11 (x64)
- Node.js 20+ and npm 10+ for development
- A Microsoft account that owns Minecraft: Java Edition for online play (offline mode works without one)

---

## Setup

```bash
git clone https://github.com/friendlyssmp-blip/Unknow-Launcher.git
cd Unknow-Launcher
npm install
cp .env.example .env
```

Fill in `.env` only for optional integrations:

```env
MS_CLIENT_ID=        # development override; release builds embed their own public client ID
DISCORD_CLIENT_ID=
```

### Microsoft login

Microsoft authentication uses the OAuth 2.0 **device code** flow with a public client, so no client secret
exists. Players never create Azure apps or paste client IDs: release builds ship a public client ID in
[`src/shared/msClientId.ts`](src/shared/msClientId.ts).

```ts
// src/shared/msClientId.ts
export const DEFAULT_MS_CLIENT_ID = 'c36a9fb6-4f2a-41ff-90bd-ae7cc92031eb' // public client, no secret
```

That value is currently Prism Launcher's public registration, the only ID we verified to accept the device
code flow with the `XboxLive.signin` scope. It is a stopgap: sign-ins are attributed to Prism's Azure app and
could be revoked, so swapping it for Unknow Launcher's own registration is the long-term fix.

The launcher resolves the ID in this order: `MS_CLIENT_ID` from `.env` (when non-empty) →
`DEFAULT_MS_CLIENT_ID` → “not configured”.

Maintainer setup for Unknow's own app (once per build):

1. Open the [Azure Portal](https://portal.azure.com) and go to **Microsoft Entra ID → App registrations**.
2. Click **New registration**.
3. Name it `Unknow Launcher` and choose **Accounts in any organizational directory and personal Microsoft accounts**.
4. Leave **Redirect URI** empty (device code flow does not use one).
5. After creation, copy the **Application (client) ID**.
6. Open **Authentication → Advanced settings** and set **Allow public client flows** to **Yes**. Save.
7. Add **API permissions → Xbox Live → XboxLive.signin** (delegated) and grant consent.
8. Paste the ID into `DEFAULT_MS_CLIENT_ID` and rebuild.

For local development you can set `MS_CLIENT_ID` in `.env` instead of editing the constant. Development builds
read `.env` from the project root, installed builds from `%APPDATA%\UnknowLauncher\.env`, and portable builds
from the folder next to the executable.

With an ID present, **Add Microsoft account** opens the device-code dialog, opens the Microsoft login page with
the code prefilled, and waits for the Xbox Live → XSTS → Minecraft → ownership chain. Without an ID the launcher
still works: offline accounts are unaffected and the Accounts settings page shows a short maintainer notice.

The launcher never sees your password. Tokens are stored in `accounts.json` on your machine.

### Environment variables

| Variable            | Required | Purpose                                                                 |
| ------------------- | -------- | ----------------------------------------------------------------------- |
| `MS_CLIENT_ID`      | No       | Development override for the embedded public client ID.                 |
| `DISCORD_CLIENT_ID` | No       | Discord application ID used for Rich Presence.                          |

`.env` is git-ignored. Never commit secrets.

---

## Development

```bash
npm run dev        # Electron + Vite with hot reload
npm run typecheck  # TypeScript for main, preload and renderer
npm run build      # Typecheck + production bundle into out/
npm run dist       # Build + Windows NSIS installer into dist/
npm run lint       # ESLint
npm run format     # Prettier
```

The renderer runs in a sandboxed browser context; all privileged operations go through the typed
`window.api` bridge defined in `src/preload/index.ts`.

### CurseForge proxy

CurseForge requests go only through the community proxy `https://reimagined-cf-proxy.onrender.com`.
The launcher never contains, reads, logs or sends a CurseForge API key. Modrinth uses the official
`https://api.modrinth.com/v2` API and sends a descriptive User-Agent; neither provider needs a key from you.

> The public proxy is a free Render service and can be asleep or rate-limited. Search automatically falls back to
> Modrinth in the **Both** tab after a short timeout, so content browsing keeps working.

---

## Building and releasing

### Manual release (recommended)

```bash
npm run release patch    # or: minor / major
```

The script:

1. bumps `package.json` (`patch`, `minor` or `major`),
2. typechecks and builds the app,
3. builds the Windows NSIS installer and `latest.yml` with electron-builder,
4. commits everything, tags `vX.Y.Z` and force-pushes the tag,
5. pushes `main`,
6. publishes a GitHub Release with the installer and update metadata (uses the authenticated `gh` CLI,
   or falls back to electron-builder with `GH_TOKEN`).

PowerShell helper:

```powershell
.\scripts\release.ps1 -Bump patch
```

Requirements: the repo remote is configured and `git` is authenticated. `gh auth login` once to use the
GitHub CLI, or set `GH_TOKEN` / `GITHUB_TOKEN` in your environment.

> If `gh` is not installed, publishing uses electron-builder:
> `GH_TOKEN=... npx electron-builder --win nsis --publish always`

### GitHub Actions

`.github/workflows/release.yml` builds and publishes automatically whenever a tag matching `v*` is pushed.
It uses the repository `GITHUB_TOKEN` with `contents: write` permission, produces the installer and
`latest.yml`, and uploads the artifacts.

electron-builder publish configuration is already set to GitHub:

```yaml
publish:
  provider: github
  owner: friendlyssmp-blip
  repo: Unknow-Launcher
```

### Updates in the app

- The packaged launcher checks for updates on startup and every four hours.
- Available updates show a badge in the title bar/sidebar and an **Updates** section in Settings.
- Release notes are rendered with Markdown, download progress is shown, and **Restart & Install** applies the update.

### Icons, logos and branding

All icons are generated from `logos/app_logo.png` (the “U” mark) with a dependency-free script:

```bash
npm run icons
```

It writes:

- `build/icon.png` (1024×1024, used by the window, tray and `extraResources`),
- `build/icons/{16,24,32,48,64,128,256,512,1024}.png`,
- `build/icon.ico` — multi-size ICO with 32-bit BMP members for 16/32/48/64/128 and a PNG 256 member,
- `build/icon.icns` — PNG members for macOS tooling,
- `src/renderer/src/assets/brand/icon.png` (title bar, sidebar, splash, About),
- `docs/app-icon.png` and `docs/social-preview.png`.

`electron-builder.yml` points `win.icon` at the ICO and `mac.icon` at the ICNS, so the taskbar, desktop
shortcut, Start menu entry, installer and executable all use the same static icon. Animated GIF/WebP is only
accepted for instance and group banners, never for system icons.

The wordmark `logos/unknow_launcher.png` is used inside the app (title bar, sidebar, splash screen, Home hero
and About). Provider marks live in `logos/CurseForge_logo.svg` and `logos/Modrinth_logo.svg` and are inlined by
`npm run provider-icons`.

**GitHub side (manual, one time):** GitHub does not read repository files for its avatar or social preview.
Upload `docs/app-icon.png` under *Settings → General → Social preview* and as the organization/repository avatar,
and `docs/social-preview.png` as the social preview image. The README header already renders both the icon and
the wordmark.

### Standalone updater

Every release also attaches `UnknowLauncher-Updater.exe` (about 20 KB, no runtime required beyond the .NET
Framework included with Windows):

- Detects an existing per-user install (`%LOCALAPPDATA%\Programs\Unknow Launcher`, registry uninstall entries or
  shortcuts registered by the installer) and reads its version from the executable.
- Queries the public GitHub Releases API, compares versions and either installs the latest build or says
  **“You are up to date (vX.Y.Z)”**.
- Downloads the same NSIS installer with a progress window, runs it silently and offers to launch the app.
- Closes only the launcher process before installing; a running Minecraft started by the launcher is never killed.
- Ships no API keys and talks to GitHub Releases only.

Build it locally with:

```powershell
powershell -File tools/updater/build.ps1
```

CI builds it on every tag and uploads it to the release next to the installer and `latest.yml`.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Microsoft sign-in says it is not configured | That build has no embedded client ID. Maintainers: set `DEFAULT_MS_CLIENT_ID` in `src/shared/msClientId.ts` (or `MS_CLIENT_ID` in `.env` for development) and rebuild; the Azure app must allow public client flows. |
| Game exits immediately | Open the instance **Logs** tab, then run **Repair files**. The crash banner lists common fixes. |
| Wrong Java version | Settings → Java → **Detect Java**, or let the launcher download Temurin automatically. |
| CurseForge search fails | The community proxy may be asleep or rate-limited. Try again shortly; Modrinth still works. |
| Mods do not load | Check the loader matches the mod, and the mod version matches the instance Minecraft version. |
| Installer update fails | Publish `latest.yml` together with the `.exe` (the release script does this automatically). |
| Blank window after an update | Settings → Advanced → **Reset and restart**, then reinstall from the latest release. |
| `Cannot create symbolic link ... winCodeSign` while packaging | Enable **Windows Developer Mode** (or run the terminal as administrator) so electron-builder can extract its signing tools. The release script falls back to packaging without executable icon/version editing if symlinks are unavailable. |

Logs: `%APPDATA%\UnknowLauncher\logs\launcher.log` and per-instance `logs/launch.log`.

---

## License

MIT © 2026 Unknow Launcher. See [LICENSE](LICENSE).

Minecraft is a trademark of Mojang Studios. This project is not affiliated with Mojang or Microsoft.
CurseForge and Modrinth content belongs to its respective authors.
