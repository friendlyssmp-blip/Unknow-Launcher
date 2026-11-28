<!-- 0.6.0 -->
Unknow Launcher 0.6.0 is the biggest interface pass so far: Home, Discover, Browse, Instances, Servers and Settings now read real data, installing is reversible, updates are readable at a glance, and the launcher no longer keeps working while it has nothing to do.

## Added

- **Stackable task notifications.** Toasts queue up to four with an "+N more" line, pause their countdown while the pointer is over them, show a progress bar and an Undo action where it applies. Duplicates are collapsed, and the limit is capped so a big install cannot flood the screen.
- **Trash and Undo for mods, resource packs, shaders, data packs and worlds.** Deleting moves the entry to `.unknow-trash/` with a journal that keeps the provider, project and version, so Undo restores the exact row — not a generic local file. The Mods table shows the trash, supports multi-select with <kbd>Del</kbd>, a right-click menu with pin, and a confirmation that names dependents ("Fabric API is required by 3 mods"), pinned projects and pending restarts.
- **Real server status.** Servers are pinged in a pool of four with a three-second timeout, cached for 60 seconds (15 for an empty answer), and the page shows "Checking x/y" instead of pretending every row is online. The icon colour follows the server name so a list is recognisable before the pings land.
- **Loader matrix when creating an instance.** The dialog builds a matrix of which loaders exist for each Minecraft version, with disabled options, real suggestions and a memory of the last choice. Answers are cached for ten minutes.
- **Discover and Home with real data.** Home shows the actual release and snapshot versions, news, changelog, recent instances, modpacks and playtime. Discover is modpacks and servers only: a featured pack that rotates daily, trending, new, recently updated, collections and featured servers. Individual mods live in Browse.
- **Browse improvements.** The destination instance, its Minecraft version and loader are always visible, and Remove/Update is decided per project, not per provider, so a project installed from CurseForge is not offered again by Modrinth.

## Changed

- **Settings reorganised into ten categories** — General, Appearance, Java, Game, Content, Accounts, Privacy, Advanced, Updates, About — with one searchable index. The Language choice is gone because the launcher is English everywhere, and the update channel setting is gone too.
- **Updates read like a sentence.** Settings shows *Up to date*, *Update available: vX*, *Downloading 42 %*, *Ready to install* or *Checking…*, with no duplicated message and no "no update available" toast on every check.
- **Keybinds are gone.** The sidebar entry, the Settings panel, the settings index and the Ctrl+K palette no longer exist; `options.txt` was never touched and still is not.
- **More honest Home and Instances.** Empty groups are hidden instead of printed as "Ungrouped 0", the drag target only appears while dragging, banners keep a readable gradient, icons are no longer cropped, chips carry their own background, and there is a third gallery view.
- **Fewer background round trips.** Screenshot and news requests are cached, list pages are split into lazy chunks, long mod and content tables are virtualised, and provider calls are deduplicated and rate-limited.

## Fixed

- **Microsoft sessions survive a 401.** A rejected token is refreshed once and the request is retried instead of signing the account out; tokens are encrypted with `safeStorage`, refresh runs in the background, and a wake from sleep triggers a refresh sweep.
- **The launcher notices a frozen renderer.** An event-loop monitor logs frames over 100 ms, and an unresponsive window is reloaded after eight seconds. A performance overlay in Settings → Advanced shows the current lag and memory when troubleshooting.
- **Notification spam.** Repeated messages are deduplicated, the queue is bounded, and successful tasks leave on their own.

## Tests

- `npm test` runs 99 checks, including the new session-policy and loader-matrix suites; `npm run typecheck`, `npm run lint` and `npm run build` pass.
- Visual review, startup time, idle CPU, RAM and frame rate were **not** measured from this environment: there is no browser window or running game here, so those numbers still need a desktop session.
