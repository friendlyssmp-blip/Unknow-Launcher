# UI_INVENTORY — Unknow Launcher

Inventory of every screen, dialog, panel, menu, notification and flow in the renderer.
Status values: **hecho** (redesigned), **pendiente** (not redesigned yet), **base** (design tokens only).

> Scope rule: this redesign changes appearance only. Logic, stored data, settings keys and IPC calls stay untouched.
> Default theme: minimalist palette (`#0D0F13` app, `#12151B` cards/fields, `#242832` borders, `#1C1F26` dividers, `#F4F5F7` text, `#8B909C` secondary, `#F2C14E` gold accent, Inter font). Custom themes and backgrounds keep working through `lib/theme.ts`.

## 1. Shell and navigation

| Screen / element | File | Functions (must keep) | Status |
|---|---|---|---|
| Title bar | `components/TitleBar.tsx` | App logo + back / forward history, update pill (available / downloading % / ready to install) opens Settings → Updates, version label, minimize, maximize/restore, close | hecho |
| Sidebar | `components/Sidebar.tsx` | Nav: Home, Instances (count badge), Discover, Browse, Servers, Skins; bottom: Downloads (active badge), Settings, Help; collapse pin (`sidebarPinned`), New instance button, update available link, account shortcut, GitHub link, Help modal | hecho |
| Top bar | `components/TopBar.tsx` | Command palette button (Ctrl+K), Tasks badge with progress opens task panel, update pill, account pill with menu (switch account, add Microsoft, add offline, manage accounts, sign out), three-dot menu (create instance, import instance, settings, check updates, open data folder, about) | hecho |
| Help modal | `components/Sidebar.tsx` | Shortcut list, instances path note, Open logs, Open data folder, GitHub & docs | hecho |
| Add offline account modal | `components/TopBar.tsx` | Username field, validation (3–16 chars), Cancel / Add account | hecho |
| Microsoft login not configured modal | `components/TopBar.tsx` | Explanation, maintainer setup guide link, Close | hecho |
| About modal | `components/TopBar.tsx` | Version info, description, GitHub, Open logs | hecho |
| Command palette | `components/CommandPalette.tsx` | Ctrl+K, search pages, instances, settings, projects; keyboard navigation; create instance action | pendiente |
| Toasts | `components/Toasts.tsx` | Stacked notifications, success / error / info, actions (Undo, Retry, Replace, Cancel, Delete…), icon or initial, timer bar, dismiss, only-errors / do-not-disturb settings, position setting | pendiente |
| Downloads drawer | `components/DownloadsPanel.tsx` | Floating list of active transfers with progress, cancel, clear | pendiente |
| Task bar | `components/TaskBar.tsx` | Global tasks (game launches, installs, scans, Java, imports) with progress, cancel/retry/clear | pendiente |
| Update notice | `components/UpdateNotice.tsx` | In-app update available/downloading/downloaded actions | pendiente |
| Startup intro | `components/Intro.tsx` | Animated logo, skip (click/key), `showIntro` / `shortIntro` settings | pendiente |
| Background layers | `components/BackgroundFX.tsx` | Custom background image/GIF, stars, moon, palette tint, static/paused/saver modes | pendiente |
| Performance overlay | `components/PerfOverlay.tsx` | Optional FPS/lag overlay (`showPerfOverlay`) | pendiente |
| Error boundary | `App.tsx` | Something went wrong screen, Try again, Reload launcher, technical details | hecho |

## 2. Pages

| Screen | File | Functions | Status |
|---|---|---|---|
| Home | `pages/Home.tsx` | Greeting, latest instance/Continue, stats, popular modpacks, launcher update, news, account panel, quick links footer | hecho |
| My Instances | `pages/Instances.tsx` | Search, loader filter, sort (last played/name), grid/list toggle, groups view + drag and drop, instance card (play, stop, menu), create, import, groups panel | hecho |
| Instance page | `pages/InstancePage.tsx` | Header (logo, name, version/loader/RAM/time), Edit, Play with menu (restart, kill, folder, export…), tabs Content / Logs / Screenshots, content type chips with counters, search, duplicate review, update all, mod rows (enable/disable, update, remove, info), worlds, screenshots, logs viewer, add content | hecho |
| Discover | `pages/Discover.tsx` | Version/loader selects, refresh, featured pack, trending modpacks, new modpacks, open project detail, infinite/scroll loads, error/retry | pendiente |
| Browse | `pages/Browse.tsx` | Install target instance select, search, sort, source chips (both/CurseForge/Modrinth), type chips, cards with install/installed state, remove, pagination | pendiente |
| Servers | `pages/Servers.tsx` | Saved servers (add, edit, delete, join with instance, ping status), Explore servers (search, category/version filters, add, join) | pendiente |
| Skins | `pages/Skins.tsx` | 3D skin preview, Elytra toggle, Rotate, account/model info, Choose skin, Save, Download, Classic/Slim, capes grid (equip/remove), saved skins library (rename, apply, delete), offline skin support | pendiente |
| Downloads | `pages/Downloads.tsx` | Summary counts, in-progress and finished tasks, cancel, retry, open folder, clear finished, also launches / Java / mod scans | pendiente |
| Settings | `pages/settings/index.tsx` | Search (Ctrl+F), 11 category chips: General, Appearance, Java & memory, Game, Content & downloads, Storage, Accounts, Network, Advanced, Updates, About; jump to setting + highlight; reset-to-default with confirm; saved indicator | pendiente |
| Help | `components/Sidebar.tsx` | GitHub link, shortcuts, open logs/data | pendiente |

## 3. Dialogs and wizards

| Dialog | File | Functions | Status |
|---|---|---|---|
| Create instance | `components/CreateProfileDialog.tsx` | Icon/banner upload, name, description, group select + inline create, Minecraft version select + Releases/Snapshots/All, loader matrix cards, loader version select, progress while creating, Cancel / Create | hecho |
| Add content | `components/ContentBrowser.tsx` | Search, sort, filters (source, version, loader), install/installed/remove states, target instance, pagination | hecho |
| Instance settings | `components/InstanceSettingsModal.tsx` | Depending on tab: name, group, description, Minecraft version, loader, RAM, Java, resolution, fullscreen, JVM args, env vars, pre-launch/post-exit, auto-join, logo editor, banner | pendiente |
| Instance card | `components/InstanceCard.tsx` | Grid and list card: banner or logo, MC/loader badges, running badge, playtime, last played, play/stop, context menu | hecho |
| Content list table | `components/ContentListTable.tsx` | Installed content rows: search, sort, checkboxes, update/retry state, environment, enable toggle, delete, info modal, dependency prompt, duplicate review | hecho |
| Instance logo editor | `components/LogoEditor.tsx` | Pick image, drag/zoom crop, save 256×256 PNG, remove logo | pendiente |
| Delete instance | `components/DeleteInstanceDialog.tsx` | Info about files/backups, delete backups option, confirm/cancel | pendiente |
| Groups panel | `components/GroupsPanel.tsx` | Create, rename, delete groups, color/icon picker, order, move instances, drag/drop | pendiente |
| Import instance | `components/ImportInstanceModal.tsx` | Tabs By code / By file, paste code / pick file or folder, preview, import with progress, cancel, error messages | pendiente |
| Export instance | `components/ExportInstanceModal.tsx` | Export with code / as .zip or .mrpack, content picker, package name/version, include local mods with licence, expiry, result with copy/save, progress, cancel | pendiente |
| Export content picker | `components/ExportContentPicker.tsx` | Sections (mods, resource packs, shaders, data packs, configs, options, worlds), presets, search, select all/none, shift range, sizes | pendiente |
| Project detail | `components/ProjectDetailModal.tsx` | Gallery, description, versions list, install specific file, install/installed/remove, open provider page | pendiente |
| Play error | `components/PlayErrorDialog.tsx` | Stage, host, HTTP status, message, Retry, Copy diagnostics, open logs | pendiente |
| Microsoft sign-in | `components/MicrosoftSignInModal.tsx` | Device code, copy code, open login page, cancel | pendiente |
| Color picker | `components/ColorPicker.tsx` | HEX/HSL/RGB, opacity, eyedropper, presets, recent colours | pendiente |
| Browse modal wrapper | `components/BrowseModal.tsx` | Opens content browser as a modal from instance page | pendiente |
| Mod delete confirmation | `pages/InstancePage.tsx` / `ContentListTable.tsx` | Confirm remove, optional Undo toast | pendiente |

## 4. Menus, panels and notifications

| Element | File | Functions | Status |
|---|---|---|---|
| Account dropdown | `components/TopBar.tsx` | Switch account, status badges, add Microsoft/offline, manage, sign out | pendiente |
| Top bar three-dot menu | `components/TopBar.tsx` | Create instance, import, settings, check updates, open data folder, about | pendiente |
| Instance card menu | `components/InstanceCard.tsx` | Play/stop, edit, export, duplicate, open folder, delete | hecho |
| Instance page Play menu | `pages/InstancePage.tsx` | Play, restart, kill, open folder, export modpack | pendiente |
| Instance page context menu | `pages/InstancePage.tsx` | Edit, export, open folder, delete | pendiente |
| Content row menu / actions | `components/ContentListTable.tsx` | Enable/disable, update, remove, info, open file, selection actions (update selected, disable, delete) | hecho |
| Settings section nav | `pages/settings/index.tsx` | Section selection, search results, focus/highlight | pendiente |
| Server dialogs | `pages/Servers.tsx` | Add/edit/delete saved server, join with instance picker, ping refresh | pendiente |
| Toast actions | `components/Toasts.tsx` | Inline actions (Undo, Retry, Replace, Cancel, Delete), dismiss | pendiente |
| Task panel/drawer | `components/TaskBar.tsx`, `DownloadsPanel.tsx` | Task list, progress, cancel/retry/clear | pendiente |
| Command palette | `components/CommandPalette.tsx` | Search and actions | pendiente |

## 5. Settings categories (all options must stay)

| Category | File | Functions | Status |
|---|---|---|---|
| General | `pages/settings/general.tsx` | After launch behavior, close behavior, start with Windows, Discord Rich Presence, settings export/import | pendiente |
| Appearance | `pages/settings/appearance.tsx` | Theme presets, custom background colour, accent/colour picker, background image, blur, dim, image palette mode, saved themes (save/apply/delete/export/import), animations, compact, glow, toast position, intro options, measure background, performance mode | pendiente |
| Java & memory | `pages/settings/java.tsx` | Java path detect/browse, RAM min/max, recommended RAM, default JVM args, resolution, fullscreen | pendiente |
| Game | `pages/settings/game.tsx` | Auto join server, pre-launch/post-exit, game behavior options | pendiente |
| Content & downloads | `pages/settings/content.tsx` | Parallel downloads, content watch, backup scan seconds, max backups, release channel, clear mod caches, update check interval, auto install updates | pendiente |
| Storage | `pages/settings/storage.tsx` | Scan disk, categories, clean selected, cached scan, cancel, custom dirs | pendiente |
| Accounts | `pages/settings/accounts.tsx` | Account list, add Microsoft/offline, refresh session, set active, remove, skins per account | pendiente |
| Network | `pages/settings/network.tsx` | Proxy, connection test, timeouts? | pendiente |
| Advanced | `pages/settings/advanced.tsx` | Debug logging, diagnostics report, connection test, per-host checks, open data/logs | pendiente |
| Updates | `pages/settings/updates.tsx` | Current version, channel, check for updates, download/install, restart, release notes | pendiente |
| About | `pages/settings/about.tsx` | Version, links (GitHub, logs), credits/licenses | pendiente |

## 6. Redesign phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Tokens, font and reusable components (`lib/theme.ts`, `index.css`, `ui.tsx`, Tailwind) | hecho |
| 2 | Sidebar, TitleBar, TopBar, Home, shell/ErrorBoundary | hecho |
| 3 | My Instances, Instance page, Create instance, Add content | hecho |
| 4 | Discover, Browse, Servers | pendiente |
| 5 | Skins, Downloads, Settings, Help | pendiente |
| 6 | Dialogs, menus, panels, toasts, intro, overlays and final review | pendiente |

## 7. Known limits of this environment

- The app cannot be visually inspected from this environment. Each phase is checked with `npm run typecheck`, `npm test` and `npm run build`; on-screen verification stays with the user.
