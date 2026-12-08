<p align="center">
  <img src="logos/logo_transparent.png" width="112" alt="Unknow Launcher" />
</p>

<h1 align="center">Unknow Launcher</h1>

<p align="center">
  A clean, ad-free Minecraft: Java Edition launcher for Windows — instances, loaders, CurseForge and Modrinth
  content, servers, skins and self-updates in one dark interface.
</p>

<p align="center">
  <a href="https://github.com/friendlyssmp-blip/Unknow-Launcher/releases/latest"><img src="https://img.shields.io/github/v/release/friendlyssmp-blip/Unknow-Launcher?style=flat-square&label=version&color=e7c07b" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/friendlyssmp-blip/Unknow-Launcher?style=flat-square&color=e7c07b" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078d4?style=flat-square" alt="Windows 10 and 11" />
  <a href="https://github.com/friendlyssmp-blip/Unknow-Launcher/releases"><img src="https://img.shields.io/github/downloads/friendlyssmp-blip/Unknow-Launcher/total?style=flat-square&label=downloads&color=e7c07b" alt="Downloads" /></a>
</p>

<p align="center">
  <a href="#installation">Download</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#features">Features</a> ·
  <a href="#build-from-source">Build from source</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="README.es.md">Español</a>
</p>

---

Unknow Launcher manages Minecraft installations the way a desktop app should: per-instance folders, a real
download queue, loader builds resolved from the official metadata, and content from both CurseForge and
Modrinth. Everything is stored locally; there is no account system of our own, no analytics and no bundled
software.

## Screenshots

All captures use a demo profile with sample instances, servers and mods. To refresh them, see the checklist in
[`docs/screenshots/README.md`](docs/screenshots/README.md).

<p align="center">
  <img src="docs/screenshots/home.png" width="440" alt="Home dashboard" />
  <img src="docs/screenshots/instances.png" width="440" alt="My Instances" />
</p>
<p align="center"><sub><b>Home</b> — continue playing, stats, modpacks and news · <b>My Instances</b> — groups, filters and cards</sub></p>

<p align="center">
  <img src="docs/screenshots/groups.png" width="440" alt="Groups panel" />
  <img src="docs/screenshots/discover.png" width="440" alt="Discover" />
</p>
<p align="center"><sub><b>Groups</b> — colors, emoji, banners and membership · <b>Discover</b> — curated CurseForge and Modrinth rows</sub></p>

<p align="center">
  <img src="docs/screenshots/browse.png" width="440" alt="Browse" />
  <img src="docs/screenshots/servers.png" width="440" alt="Servers" />
</p>
<p align="center"><sub><b>Browse</b> — search both providers together · <b>Servers</b> — saved list, live ping and curated servers</sub></p>

<p align="center">
  <img src="docs/screenshots/skins.png" width="440" alt="Skins" />
  <img src="docs/screenshots/settings.png" width="440" alt="Settings" />
</p>
<p align="center"><sub><b>Skins</b> — 3D preview, capes and library · <b>Settings</b> — appearance, Java, downloads and updates</sub></p>

## Features

### Instances

- Create instances for any release, snapshot or legacy version, with an optional group and custom icon.
- Duplicate, rename, re-group, repair, export and delete; the delete dialog shows disk usage, mods, worlds and
  backups, and can delete those backups too. Each instance keeps its own folder under
  `instances/<name>` (collisions get ` (2)`, ` (3)`). Renaming moves the folder, and folders named after an
  older id are migrated on startup.
- Per-instance settings: Java path, minimum/maximum RAM with an auto-recommended heap, JVM arguments,
  resolution, fullscreen, environment variables, pre-launch and post-exit commands, and an auto-join server.
- Change the Minecraft version and mod loader later; Fabric switches between its modern and Legacy branches
  automatically when the version requires it.
- Cards show loader, version, playtime, last played and live status; list and grid layouts, search, sorting and
  quick group filters.
- Import **By code** or **By file**: a code, a CurseForge zip, a Modrinth `.mrpack`, a Prism/MultiMC
  instance or an exported Unknow instance, always after a preview and never over an existing instance.
- Export in two ways — **Export with code** and **Export as .zip or .mrpack** — both with the same content
  screen: mods, resource packs, shaders, data packs, configs, options and, for files, worlds. Launcher data
  always travels, and the steps read **Choose · Content · Code** or **Choose · Content · Format · Download**.
  The footer keeps Back, Continue and the live count on screen while only the body scrolls.
- A short code is used when GitHub is connected and a long one otherwise, and an optional 7-day expiry deletes
  the gist. Export never offers a direct link.
- Exports show real progress with Cancel in the dialog and in the Tasks card; the result lists what was
  written and what was skipped, and a file can be saved wherever you choose.

### Loaders

| Loader       | How it is installed                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| **Vanilla**  | Mojang version manifest, client jar, libraries, natives and assets with SHA1 verification.               |
| **Fabric**   | Fabric meta. Minecraft 1.13.2 and older use Fabric's Legacy branch automatically; the UI always says Fabric. |
| **Forge**    | Forge installer downloaded from the official Maven (`maven.minecraftforge.net`) and run headlessly.      |
| **NeoForge** | NeoForge Maven metadata and installer, including pre-releases when no stable build exists.               |
| **Quilt**    | Quilt meta plus Quilted Fabric API and Mod Menu for the starter set.                                     |

- Loader builds are resolved for the exact Minecraft version, including the 2026 calendar scheme (`26.1`,
  `26.2`, `26.3`). Every lookup logs the queried URL and how many builds matched to `launcher.log`.
- When a loader has no build for the chosen version, the create dialog says so before the instance is made and
  suggests an alternative instead of producing a broken install.
- **OptiFine is not a supported loader.** The launcher does not run the OptiFine installer; where the version
  allows it, add the OptiFine jar to a Forge instance's `mods` folder manually.

### Starter mods

Fabric-family instances get the mods their version actually supports, installed from Modrinth after the loader:

- Fabric 1.17+: Fabric API, Mod Menu and Sodium.
- Fabric 1.14–1.16: Fabric API and Mod Menu.
- Fabric Legacy (1.13.2 and older): Legacy Fabric API only, because Mod Menu and Sodium do not exist there.
- Quilt: Quilted Fabric API and Mod Menu.

Modpack installs skip the starter set so the pack's own versions are not overwritten. A failed starter mod never
blocks instance creation; it appears as a skipped item in the progress panel and in the log.

### Discover and Browse

- One search across CurseForge and Modrinth, or each provider on its own, for mods, modpacks, resource packs,
  shaders, data packs and worlds.
- Official provider marks on results, in the provider switcher and in project details.
- Discover is modpacks and servers only: a featured pack that rotates daily, trending, new, recently updated,
  collections and featured servers with real ping results. Individual mods, packs, shaders and worlds live in Browse.
- Browse always shows the destination instance with its Minecraft version and loader, plus removable filter chips
  and an **Install N** batch action for the selected projects.
- Project details with gallery, description, links, dependencies and a simplified Files tab: releases only by
  default, a **Show beta / alpha** switch, one collapsible section per Minecraft version with small loader chips,
  a **Latest compatible** file on top and everything else behind **Show all**.
- **Install** picks the newest file that matches the destination instance's version and loader, resolves required
  dependencies, downloads them through the shared queue and reports progress per file. With no instance
  selected, a quick picker asks where to install instead of failing.
- Installed files can be enabled/disabled (`.jar.disabled`), updated, updated in bulk, deleted, and checked for
  new versions. Mods and resource packs can even be applied to a running game through the launcher's own game
  agent; otherwise the change waits for the next start.
- The mods list puts **Updates available** on top with its own header and keeps the rest alphabetical, with
  **All / Updates / Local** filters. Row actions (update, enable, details, show in folder, copy file name,
  delete) live on right-click; there is no overflow menu to hunt for.
- **Mod Manager** is one panel for every mod action, with **Overview / Updates / Clean / Compatibility /
  Modpack** tabs that all read the same analysis, so the list, the counters, the health bar and each tab always
  agree. Every review shows `7.2.7 → 7.2.8` chips, real icons and an undoable summary, and **Fix everything
  safe** applies only compatible updates and exact duplicates.
- Updates are decided by build identity (`versionId`/SHA-1), never by comparing version names, and duplicates by
  the mod id inside the jar plus its loader, so one mod matched by CurseForge and by Modrinth is still one mod.
  A `.jar.disabled` next to its active jar is reported as a disabled copy and is never removed as a duplicate.
- A replacement downloads to `.unknow-tmp/`, checks size, SHA-1 and the mod id, moves the old jar to the trash,
  renames the new one in and verifies the folder afterwards. A leftover copy is reported as well, and Undo keeps
  a file in the trash when it cannot restore it.
- Mod icons come from the jar's own `icon` entry (any size), then the usual asset paths, then the project's online
  logo, and only then a generated letter. Remote logos are fetched by the main process, cached on disk and served
  from `unknow://`, so a slow CDN never leaves a broken image in the grid.
- Vanilla instances only accept resource packs, data packs and worlds. Mods and shaders are hidden in the UI and
  rejected by the main process with a clear message suggesting Fabric, Forge, NeoForge or Quilt.
- Modpack installation understands CurseForge `manifest.json`, Modrinth `.mrpack` and Prism/MultiMC packs,
  including overrides and per-file downloads with a failure summary.

### Servers

- Saved server list with name, address and optional instance, plus a live Server List Ping showing MOTD, player
  count, latency and favicon.
- Add, remove and one-click **Join**: the launcher sets the instance's auto-join address, starts the game and
  connects to that server.
- **Explore** a curated list of public networks with categories and version filters, live player counts and
  **Add to list**.
- Missing favicons fall back to a public icon resolver and then to a neutral glyph, so cards never break.

### Skins

- 3D preview powered by `skinview3d`, with walk/idle animation, rotation you can pause, and the equipped cape on
  the character's back.
- Switch between Classic and Slim models; the preview updates without being rebuilt, so rotation does not restart.
- Apply a skin to a Microsoft account by choosing a file or picking one from the library — no confirmation step.
  A toast reports success or failure and offers **Undo**.
- Every skin is validated and normalized before it is saved or uploaded: legacy 64×32 sheets become 64×64 with
  mirrored arms and legs, HD sheets are resized without smoothing, and the result is always a 64×64 RGBA PNG
  under the 24 KB limit. **Download skin** exports exactly that file.
- Named skin library (save, rename, delete) shared across Microsoft accounts, plus per-account offline skins.
- Offline accounts get their skin through a small resource pack that the launcher applies at every launch, and
  their head avatars use the same texture.

### Accounts

- Microsoft/Xbox sign-in with the OAuth device-code flow: the launcher shows a code, opens the Microsoft page and
  waits for the Xbox Live → XSTS → Minecraft chain. Passwords never reach the launcher.
- Multiple accounts, automatic token refresh before launching, and account switching.
- Offline accounts for LAN play, clearly labelled as offline, with their own skins.
- Account heads in Settings and the sidebar come from the real skin texture.

### Groups

- A dedicated **Groups** panel to create groups with a name, color, emoji/initials and an optional animated
  banner.
- Assign any instance to one or more groups with checkboxes, search inside the panel, reorder groups with the
  arrow controls and delete a group without touching its instances.
- My Instances shows collapsible group sections with instance counters, a chip row to filter by group, plus the
  usual search and sorting. Instances that belong to several groups appear under each of them.
- Legacy text groups from older versions are migrated to real groups on startup.

### Appearance and animations

- Accent color, three dark themes (Dark, Midnight, Graphite), compact density and a global animations switch.
- Instance icons, instance banners and group banners accept PNG, JPG, animated GIF and animated WebP up to
  12 MB, validated in the main process (format, dimensions, animation).
- **Animation mode** in Settings → Appearance: play everything, play only on hover, or keep banners static.
  Animated images also pause while the launcher window is unfocused.
- Window, taskbar, Start menu and installer icons are always static.

### Java, memory and downloads

- Detects Java from `JAVA_HOME`, `PATH`, the Windows registry, Program Files, Adoptium, Microsoft, Zulu,
  BellSoft, Corretto and the launcher's runtime folder.
- Reads Mojang's `javaVersion` requirement and verifies the correct major version (8, 17, 21 or 25).
- Downloads Eclipse Temurin JREs into `%APPDATA%\UnknowLauncher\java` when no compatible runtime exists.
- Global Java path and per-instance overrides.
- Download queue with a configurable parallelism (1–10, default 3), retries, resume support for interrupted
  files, per-task progress and a downloads drawer.
- Recommended RAM based on system memory and the instance's installed mod count.

### Logs, worlds, screenshots and backups

- Live log streaming per instance with copy and clear actions, plus the newest crash report path when the game
  exits unexpectedly. Crashed instances show a banner with the usual next steps (check logs, run Repair files).
- **Worlds** tab with size and last played, world backup and delete.
- **Screenshots** tab with preview, reveal in folder and delete.
- Zip backups for instances with rotation (`maxBackups`), a backup taken automatically before a repair, and
  restore from the instance page.

### Updates

- The packaged launcher checks GitHub Releases on startup and at the configured interval, shows the release
  notes, and downloads updates with progress. **Restart & Install** applies them; auto-install can be enabled.
- Every release ships one `Unknow-Launcher-<version>-Setup.exe` plus `latest.yml`. That same setup installs,
  updates and repairs the launcher, asks before replacing another version and never closes a running Minecraft
  process.
- Update checks use no API keys and only talk to GitHub.

### Extras

- Command palette with `Ctrl+K`, and `Alt+←` / `Alt+→` for back and forward.
- System tray with recent instances, show window, open data folder and quit.
- Discord Rich Presence, on by default and controlled by one switch in Settings → General: the section
  you are on, the game you are playing with its Minecraft version and loader, and running installs with
  real progress. It waits quietly when Discord is closed and reconnects on its own.
- Toast notifications, skeletons, empty states and error messages instead of silent failures.
- English-only interface, with all user data stored locally.

## Installation

1. Open the [latest release](https://github.com/friendlyssmp-blip/Unknow-Launcher/releases/latest).
2. Download `Unknow-Launcher-<version>-Setup.exe` and run it. The installer is per-user and does not require
   administrator rights.
3. Launch **Unknow Launcher** from the Start menu or the desktop shortcut. Installed builds update themselves.
4. Already installed? Run the newer `Setup.exe`: it asks before updating, offers Repair for the same version and
   warns before a downgrade. Only launcher files are replaced; your instances stay where they are.

Uninstalling keeps your data in `%APPDATA%\UnknowLauncher` unless you delete it, so reinstalling restores every
instance.

## First steps

1. **Add an account.** Settings → Accounts → *Add Microsoft account* (device-code sign-in) or *Add offline
   account* for local play.
2. **Create an instance.** Pick a Minecraft version and a loader; the launcher installs the loader, downloads the
   game files and adds the starter mods for that loader.
3. **Install content.** Open the instance → Content → Browse, or use Discover/Browse; compatible files and
   dependencies are resolved for you.
4. **Press Play.** Java is detected or downloaded automatically, and the game starts with the right classpath
   and arguments.
5. **Join a server.** Servers → Explore for the curated list, or add your own and use *Join*.

## Requirements

| Requirement | Details                                                                 |
| ----------- | ----------------------------------------------------------------------- |
| OS          | Windows 10 or 11 (x64). Builds are published for Windows only.          |
| Runtime     | None. The installer includes Electron and the app manages Java itself.  |
| Account     | Microsoft account owning Minecraft: Java Edition for online play; offline accounts work for local play. |
| Disk        | About 350 MB per installed Minecraft version plus your mods and worlds.  |
| Development | Node.js 20+ and npm 10+ (see below).                                    |

## Build from source

```bash
git clone https://github.com/friendlyssmp-blip/Unknow-Launcher.git
cd Unknow-Launcher
npm install
cp .env.example .env   # optional, only for the overrides below
npm run dev
```

| Command             | What it does                                                    |
| ------------------- | --------------------------------------------------------------- |
| `npm run dev`       | Electron + Vite with hot reload.                                |
| `npm run typecheck` | TypeScript for the main, preload and renderer projects.         |
| `npm run build`     | Typecheck plus the production bundle in `out/`.                 |
| `npm run dist`      | Build plus the Windows NSIS installer in `dist/`.               |
| `npm run lint`      | ESLint over the repository.                                     |
| `npm run format`    | Prettier.                                                       |
| `npm run icons`     | Regenerate the UI marks and the app icon from `logos/`.         |
| `npm run provider-icons` | Copy the CurseForge/Modrinth SVGs used by the renderer.   |
| `npm run release`   | Bump, build, commit, tag and publish (see below).               |

### Environment variables

| Variable            | Required | Purpose                                                      |
| ------------------- | -------- | ------------------------------------------------------------ |
| `MS_CLIENT_ID`      | No       | Development override for the embedded public Microsoft client ID. |
| `DISCORD_CLIENT_ID` | No       | Overrides the Discord application ID embedded in the build.   |

`.env` is git-ignored. Release builds embed a public Microsoft client ID in
[`src/shared/msClientId.ts`](src/shared/msClientId.ts), so players never create an Azure app or paste an ID.
Maintainers can replace that constant with their own registration (public client flows enabled, delegated
`XboxLive.signin` permission); the `MS_CLIENT_ID` variable takes precedence when it is non-empty.

### CurseForge and Modrinth

CurseForge requests go through the community proxy `https://reimagined-cf-proxy.onrender.com/api/cf`; the
launcher never stores, reads or sends a CurseForge API key. Modrinth uses the official `api.modrinth.com/v2`
API with a descriptive User-Agent. If the free proxy is asleep or rate-limited, **Both** falls back to Modrinth
after a short timeout and shows a warning.

### Releasing

```bash
npm run release patch    # or: minor / major
```

The script bumps `package.json`, typechecks, builds, packages the NSIS installer and `latest.yml`, commits,
tags `vX.Y.Z`, pushes and publishes the GitHub Release (using the authenticated `gh` CLI or `GH_TOKEN`).

Pushing a tag is enough for CI: `.github/workflows/release.yml` builds the installer, its blockmap and
`latest.yml` on `windows-latest` and publishes them with the repository token.

### Project structure

```
src/
  main/        Electron main process: windows, tray, IPC, instances, loaders, Java,
               game launch, authentication, providers, servers, skins, groups, agent, updater
  preload/     contextBridge API (contextIsolation on, nodeIntegration off)
  renderer/    React UI: pages, components, design system, Zustand store, brand assets
  shared/      Types, defaults, version helpers and the typed IPC contract
scripts/       Icon generation, provider assets, release helper
agent/         Sources and build script for the in-game live-update agent
build/         Generated icons used by electron-builder
docs/          Brand images and UI screenshots
logos/         Source logos (app mark, wordmark, provider marks)
```

### Where data lives

```
%APPDATA%\UnknowLauncher\
  settings.json   accounts.json   instances.json   groups.json
  content.json    servers.json    skins.json
  instances/<name>/   mods, resourcepacks, shaderpacks, datapacks, saves, screenshots, logs, config
  minecraft/      versions, libraries, assets (shared game files)
  java/           downloaded Temurin runtimes
  skins/          offline skins and the generated resource pack
  backups/        instance backups
  cache/          manifests and temporary downloads
  logs/launcher.log
```

## FAQ

**Microsoft sign-in says it is not configured.** That build has no embedded client ID. Set `MS_CLIENT_ID` in
`.env` for development, or `DEFAULT_MS_CLIENT_ID` in `src/shared/msClientId.ts` for a release build; the Azure
app must allow public client flows.

**The game exits immediately.** Open the instance → Logs, then run **Repair files**. The crash banner and the
newest file in `crash-reports` usually point at the mod or loader responsible.

**The wrong Java version is used.** Settings → Java & memory → *Detect Java*, or let the launcher download a
Temurin runtime. Per-instance overrides win over the global path.

**CurseForge search fails.** The community proxy may be asleep or rate-limited. Retry shortly; Modrinth keeps
working and **Both** falls back to it automatically.

**Mods do not load.** Check that the file matches both the loader and the Minecraft version of the instance, and
that it is enabled in the Content tab.

**I want OptiFine.** OptiFine is not offered as a loader. On versions where it supports mod loading, add the
OptiFine jar to a Forge instance's `mods` folder; the launcher does not run the OptiFine installer.

**Does the launcher manage keybinds or a custom nametag?** No. Keybind editing and nametag customization are not
part of the launcher; the only keyboard shortcut is `Ctrl+K` for the command palette.

**An update failed to install.** Make sure `latest.yml` was published with the installer (the release workflow
does this). Running the release's `Setup.exe` applies the update without the in-app updater, and running it again
repairs an installation whose files were left in a bad state.

**The window is blank after an update.** Settings → Advanced → *Reset and restart*, then reinstall the latest
release if it persists.

**Packaging fails with `Cannot create symbolic link ... winCodeSign`.** Enable Windows Developer Mode or run the
terminal as administrator so electron-builder can extract its signing tools.

Logs live in `%APPDATA%\UnknowLauncher\logs\launcher.log` and in each instance's `logs` folder.

## Contributing

Issues and pull requests are welcome.

- Include the launcher version, Windows version and the relevant part of `launcher.log` in bug reports.
- Keep the UI text in English and follow the existing TypeScript/React style; run `npm run typecheck` and
  `npm run lint` before opening a pull request.
- Do not commit `.env`, API keys or personal data. New privileged work goes through the typed IPC bridge instead
  of exposing Node to the renderer.
- Write commit messages in English and keep changes focused.

## License

MIT © 2026 Unknow Launcher. See [LICENSE](LICENSE).

Minecraft is a trademark of Mojang Studios. This project is not affiliated with Mojang or Microsoft. CurseForge
and Modrinth content belongs to its respective authors.

## Credits

- Mojang Studios and Microsoft for Minecraft and the public version/metadata services.
- Fabric, Quilt, Forge, NeoForge and Legacy Fabric for their loaders and metadata.
- CurseForge and Modrinth for content APIs, and the maintainers of the community CurseForge proxy.
- `skinview3d` and `three` for the 3D skin preview.
- Electron, React, Vite, Tailwind CSS, Zustand and electron-builder for the foundation.
- Everyone who reports bugs and tests new Minecraft versions.
