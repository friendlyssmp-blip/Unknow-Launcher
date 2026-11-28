<!-- 0.5.5 -->
Unknow Launcher 0.5.5 ends the console windows that repeated after an update. The relaunch guard no longer is a batch script that polls for processes through a shell.

## Fixed

- **No more `find` console windows.** The guard that waited for the launcher to close and for the setup to finish was a generated `.cmd` built from `tasklist | find` and `timeout`: a detached batch cannot hold those waits, so it spun, reopened the launcher before the setup had replaced its files, and each relaunch armed another guard. The guard is now the launcher binary itself in a headless mode (`--watchdog-run`), which uses native process checks, opens no console and never runs a shell.
- **Guards wait for the right process.** It now waits for the launcher pid and for the exact setup pid that was started, both with a time limit, instead of matching any window titled `Setup.exe`.
- **One guard per update.** A lock file records the waiting guard and a state file records the version it reopened, so two updates in a row cannot start two guards and the same version is never reopened in a loop.
- **Bounded, always ending.** Every wait has a maximum; when it is reached the guard writes the reason to `watchdog.log` and exits instead of retrying.
- **Startup cleanup.** The leftover `.cmd` guard from older builds, dead locks and expired states are removed on start.
- **Installer close sequence.** The setup now tries a clean close first, waits, forces the launcher image closed (never its process tree, so Minecraft keeps running) and, only if it is still open, shows a single Retry/Cancel dialog instead of looping.

## Tests

- `npm test` (85 checks), `npm run typecheck`, `npm run lint` and `npm run build` pass. The new checks cover the guard request, one-guard-per-version, native pid detection, stale-file cleanup and that no shell command remains in the guard.
- The real install cycle and the NSIS dialog were not run from this environment.
<!-- 0.5.4 -->
Unknow Launcher 0.5.4 keeps the whole interface in English, restores the orange CurseForge marks and trims the memory the launcher holds while it runs.

## Fixed

- **The interface is English everywhere.** The appearance presets are now Violet, Magenta, Midnight, Orchid, Ultraviolet and Custom, the custom accent row no longer mixes languages, and the startup screen reads its status in English. Settings search still matches the Spanish words people type.
- **CurseForge is orange again.** The provider badge, the filter chip and the home modpack tag use the CurseForge brand orange instead of the launcher accent, so CurseForge and Modrinth content is told apart at a glance.

## Changed

- **Less memory while running.** Frozen GIF/WebP posters are stored downscaled and the cache is capped, so a long browsing session cannot pin tens of megabytes of full-size frames. When the launcher sits in the tray, the starfield releases its canvas buffer and rebuilds it when the window returns.

## Tests

- `npm test` (82 checks), `npm run typecheck`, `npm run lint` and `npm run build` pass.
- Memory use and the tray round-trip were not measured on a running window from this environment.
<!-- 0.5.3 -->
Unknow Launcher 0.5.3 makes updates behave like CurseForge: the launcher reinstalls itself and reopens while Minecraft keeps playing, and the interface runs smoothly again.

## Changed

- **Updates no longer wait for Minecraft to close.** When a download finishes, the launcher closes, the verified setup replaces its files and the launcher reopens on the new version — whether the update started automatically or from **Restart & install**. Minecraft is a detached process, so its window, world and in-game session are untouched; it is adopted again when the launcher starts. The old "waiting for the user" state is gone.
- **No blocking confirmation.** Updating with a game open never stops to ask: the update card simply reports that the launcher is restarting while the game keeps running.

## Fixed

- **Massive lag while using the launcher.** The full-screen frosted blur over the animated background was re-sampled on every frame the starfield moved; the darkest translucency of the same surfaces now carries the look without a backdrop filter, and the dialogs, side panel and card badges use solid tints instead of blurring a background that never stops moving.
- **Cheaper starfield.** Halos are pre-rendered once per colour and drawn as sprites instead of building a radial gradient for every star on every frame, and the paint loop no longer allocates arrays. The cursor light follows the pointer with a transform, so moving the mouse no longer invalidates the whole document's styles.
- **Paused really means paused.** The background loop is now cancelled when the window is hidden, unfocused or a game is running (and resumes on focus), instead of waking up 60 times per second to do nothing.
- **Fewer promoted layers.** The 3D tilt hint is only kept for the card under the pointer, the film grain no longer forces a full-screen blend mode, and animated banners freeze while scrolled out of view.
- **Less re-rendering.** The app shell, the sidebar and the home screen subscribe only to the values they show, so download and task progress no longer re-render the entire page tree ten times per second.

## Tests

- `npm test` (82 checks), `npm run typecheck`, `npm run lint` and `npm run build` pass.
- The install cycle (setup UI, relaunch, game adoption) and the frame rate were not measured on a real window from this environment; the changes above are compositor and paint-path fixes, not micro-optimisations.
<!-- 0.5.2 -->
Unknow Launcher 0.5.2 fixes the update that never installed while Minecraft was open. The download finished and the launcher kept running forever, so the new build was never applied.

## Fixed

- **The update card has a real install button.** With a game open the launcher downloads the update and waits on purpose (it never restarts under a game), but the interface only said "Installing the update and restarting the launcher…" and nothing happened. Settings → Updates now shows **Restart & install**, which closes and reopens the launcher with the new version; the open game keeps running. `updater:install` handles every state: downloaded installs, available downloads first, and a download in progress is never interrupted.
- **The launcher is guaranteed to close for the update.** After the verified setup starts, the launcher releases its single-instance lock and quits; if a modal, a tray-hidden window or a stuck handle keeps it alive, it now forces the exit after 8 seconds so the setup can replace its files. The same guard sits behind the electron-updater fallback.
- **Honest labels.** The title bar reads "Update ready — install" instead of "Installing update…", and the home card says "Ready — restart to install", so a waiting update can no longer look like an install that is already running.
- **The waiting message names the action.** When a game is open the state now says "Update ready — press Restart & install when you want. <game> keeps running."

## Tests

- `npm test` (82 checks), `npm run typecheck`, `npm run lint` and `npm run build` pass.
- The install path itself (setup UI, relaunch, watchdog) still needs a manual check on a real install; the automated checks cover the download verification, the attempt marker and the relaunch script.
<!-- 0.5.1 -->
Unknow Launcher 0.5.1 is a contrast pass on the new violet theme. Nothing moves or changes behaviour: the text and the brand gradient now meet WCAG AA on the night surfaces.

## Fixed

- **Muted text was 4.4:1, now 5.4:1.** `--text-muted` moves from `#7F7399` to `#8E82AB`, which clears AA against both the surface (`#120D1F`, 5.4:1) and the raised panel (`#1A1330`, 4.8:1). It is still a single token in `theme.ts` and `index.css`.
- **White labels on the brand gradient were 3.5:1 at the magenta end.** `applyTheme` now darkens each gradient stop, keeping its hue, until white reaches 4.6:1 — so the violet to magenta sweep survives while the 12px button labels stay readable. The default gradient paints `#7C3AED → #8549F2 → #C026D3`; the decorative `#D946EF` magenta is unchanged everywhere it does not carry text.
- **The Tailwind neutral scale is now violet-tinted and AA-aware.** Secondary labels across the launcher read `#9C90B8`, `#8A7EA6` and the stronger steps against `ink-900`/`ink-800` (6.4:1, 5.1:1) instead of the grey ramp that sat around 4.1:1 and 2.5:1 on the new background.

## Tests

- `npm run typecheck`, `npm run lint` and `npm run build` pass; `npm test` still runs 82 checks.
- Contrast was measured with the WCAG relative-luminance formula for the token pairs above. The visual review on a real screen and the background CPU measurement remain pending for the same reason as in 0.5.0: this environment has no browser window.
<!-- 0.5.0 -->
Unknow Launcher 0.5.0 is a new identity: a violet and magenta launcher with an animated starfield behind every screen, a wordmark intro that assembles letter by letter, and motion across buttons, cards, lists and dialogs. The orange accent is gone from the entire interface.

## Changed

- **Violet identity everywhere.** The accent, gradients, focus ring, scrollbars, toggles, active tabs, segmented controls, progress bars (instance, global, Health, Tasks and the Windows taskbar) and provider marks (including CurseForge) now come from one theme file, `src/renderer/src/lib/theme.ts`. Components only reference tokens: `--accent`, `--accent-hover`, `--accent-active`, `--accent-2`, `--accent-3`, the surfaces, `--gradient-brand` and `--shadow-accent`. The old `#f16436`, `#f59e0b`, `#e07b3c`, `#c2703f`, `#b45309` and `#d97706` accents, the orange gradients in the taskbar and progress bars, and the CurseForge tint are replaced with violet or magenta equivalents. Amber stays only where it means "update available" or "needs attention", and the green/red/grey semantic colours keep their meaning with tones adjusted for the new background.
- **Contrast and focus.** Text pairs were checked against WCAG AA (`#F4F0FF`, `#B8ABD9` and `#7F7399` on `#0A0712`/`#120D1F`), primary buttons use white on the brand gradient, and every focusable control shows a violet ring. The logo files are untouched: the sidebar mark gets a violet halo on its container instead.
- **Themes in Settings > Appearance.** Violeta (default), Magenta, Medianoche, Orquídea, Ultravioleta and Personalizado. A custom accent derives its hover, active, secondary and fuchsia shades automatically in HSL, so one colour produces a coherent palette. Theme changes apply live, save immediately, and every new option is registered in the Settings search.
- **Animated background.** A single decorative layer behind the whole launcher: deep radial base with vignette, four to six slow auroras, and a canvas starfield with depth, twinkle, parallax, constellations near the cursor, shooting stars, a soft cursor light and film grain. It pauses entirely when the window is hidden, unfocused or a game is running (configurable), drops to 30 FPS when the machine cannot hold 60, caps devicePixelRatio at 2, and paints a single static frame with **Reduce animations** or **Static background**. Optional background image, GIF or WebP, blurred and dimmed.
- **Intro.** The wordmark assembles one letter at a time with a staggered rise, a light line, a diagonal sweep and a violet pulse, over a live startup progress bar and the real loading step. It leaves after 1.9 s, never stays longer than 3.5 s, can be shortened or disabled in Settings, and reduced motion shows the finished logo and moves on.
- **Motion across the launcher.** Press ripples born at the click point, gradient sheen on Play, 3D tilt and a pointer-following glow on instance and project cards, page and tab cross-fades, modal and menu entrances, staggered list rows, shimmer on progress bars, sliding toasts, springy toggles, a sliding sidebar indicator and floating empty states. All of it is transform/opacity only, and all of it respects **Reduce animations** and the system setting.

## Notes

- **The intro reveals bands, not separate glyph images.** The 3D wordmark PNG has no transparent columns between its letters, so splitting it into fourteen independent glyphs would cut ink. Each letter band clips the same source image, which makes the assembled logo pixel-identical to the file; if the two word runs cannot be measured, the whole logo is shown instead.
- **The canvas starfield is the fallback-free path.** There is no WebGL shader: the auroras are CSS and the stars are 2D canvas, so a machine without WebGL loses nothing.

## Tests

- `npm test` runs 82 checks and still passes; `npm run typecheck`, `npm run lint` and `npm run build` pass too.
- Visual review and CPU measurement on a real screen are pending: this environment has no browser window, so the frame time and the 3% CPU target were not measured here and must be checked on a desktop session.
<!-- 0.4.4 -->
Unknow Launcher 0.4.4 fixes the Content counters: opening an instance no longer reports 0 mods (or 0 packs) while the files are right there in the folder.

## Fixed

- **An instance no longer opens saying "0 mods".** `loadCounts` in `src/renderer/src/pages/InstancePage.tsx` skipped the mods bucket on purpose, so the number only appeared after the Mods tab finished its provider check — seconds on a 60-mod folder, never if that check failed. Every content counter is now filled from the content index first and the Mods tab overrides it with the scanned number when the check ends.
- **One counter cannot wipe another.** The same function replaced the whole map, so a folder diff arriving during a scan dropped the mods number it had just learned; counters are merged now.
- **The Mods tab reports the on-disk count while it checks.** It asks the content index for the real number before the network scan starts, so the badge and the table stop claiming the folder is empty.
- **A failed mod read says so.** When the scan rejects, the tab shows "Could not read the mods" with the reason and a **Retry** button instead of the empty "No mods installed" state.

## Tests

- `npm test` runs 82 checks, unchanged: the counters are renderer state, covered by the build and the typecheck rather than the Node suite.

---

<!-- 0.4.3 -->
Unknow Launcher 0.4.3 makes the self-update trustworthy: the setup is verified before the launcher closes, a failed attempt is explained with its setup log on the next start, and a detached watchdog reopens the launcher when the installer finishes without starting it. It also includes the 0.4.2 mod-tools fixes, so users coming from 0.4.0 get them in the same update.

## Fixed

- **Updating no longer closes the launcher and leaves the old version installed.** The setup closed the launcher with `taskkill /F /T`, which ends its children too, and the setup itself runs as a child of the launcher electron-updater spawned: it killed itself right after writing its first log line, so no file was replaced and `--force-run` never had anything to relaunch. `build/installer.nsh` closes only the launcher image (no `/T`) and now logs the setup version, the end of the install and the missing-uninstaller case — which is what makes a silent failure readable.
- **The download is verified before anything closes.** `src/main/updateFiles.ts` compares the installer size and sha512 with `latest.yml`; a truncated or corrupt file is deleted and downloaded again instead of being launched, and installers left by another version are removed first.
- **A failed update explains itself on the next start.** The target version is written to `update-attempt.json` before installing. If the running build is still older, the update card shows the end of the setup log with **Retry** and **Download installer**, and a dialog offers the same plus the previous version's release page.
- **The launcher comes back even if the setup does not start it.** A detached batch watchdog in user data waits for the launcher to exit and starts it again when neither the launcher nor the setup is running. It never touches Minecraft or a process tree.
- **Updates wait for Minecraft instead of restarting under it.** With an instance running, a downloaded update is not installed automatically: the update card asks first and the game is never stopped. Auto-install on a normal quit is disabled too, so nothing installs behind the user's back.
- **The relaunched build is not mistaken for a second instance.** After `--updated`, the single-instance lock is retried for a few seconds, so a previous process still exiting cannot make the new build quit on arrival.
- **Install progress is visible and failures are not silent.** The download reports to the global task bar, the setup runs with its progress window instead of `/S`, and a refused installer, a bad checksum or a spawn error opens a dialog with the log path.

## Tests

- `npm test` runs 82 checks. The new ones cover the attempt marker, the version comparison that decides whether an update landed, installer size/sha512 verification, the watchdog script (it must never use `taskkill` or touch java) and the setup-log tail.

---

<!-- 0.4.2 -->
Unknow Launcher 0.4.2 makes updating with a game open safe: the setup no longer closes Minecraft while it replaces the launcher, and the new build adopts the instance that was already running. It also ships the mod-tools fixes — Undo restores the Content tab too, Cancel actually stops a scan, and an update built on an approximate project match asks for confirmation before it replaces a jar.

## Fixed

- **Installing an update no longer closes Minecraft.** The setup closed the launcher with `taskkill /F /T /IM "Unknow Launcher.exe"`; `/T` ends the named process *and its children*, and the game is spawned as a child of the launcher, so updating the launcher stopped every open instance. `build/installer.nsh` now closes only the launcher image (no `/T`), the detached JVM keeps running, and the restarted launcher re-adopts it (`reconcileRunningGames`), so the Running badge and the game console come back where they were.
- **The pre-update cleanup logs the games it keeps alive.** `setBeforeQuitHook` writes every running instance it leaves open before `quitAndInstall`, so a support log shows whether a game was preserved during an update.
- **Undo restores the Content rows, not only the jars.** The journal kept the files and the trash, but the index describing them was rewritten during the operation and never put back: a reverted update kept the new version and project in the Content tab (and a reverted removal had lost its row). `restoreContentRows` in `src/main/instances.ts` puts the rows captured in `applyChange` back.
- **Cancel stops the scan.** The dialog offered a Cancel button that aborted a task whose signal the scanner never read, so the click did nothing while hashing and the provider lookups ran to the end. `scanInstanceMods` takes an `AbortSignal` and checks it at every phase boundary, including the hashing worker and the update batch.
- **An approximate project match is no longer installed by one click.** The name lookup marks its result `confidence: 'name'` with "confirm it before updating", but nothing asked: the row button and "Update all" replaced the jar with a build of a project that only *looks* like the mod. Those changes are planned unchecked with the reason in the review, and the row now says "approximate match".
- **The clean review stops saying "pinned" for mods that are not.** An incompatible mod the launcher installed and that is up to date was reported as "incompatible but pinned"; the two reasons now have their own sentence.

## Tests

- `npm test` runs 71 checks. The new ones verify that undo restores the Content row of a replaced jar, that a cancelled scan rejects with "Cancelled" while a live signal still reads every mod, and that an approximate match is marked in the row and not preselected. The installer hook is NSIS and has no Node test: the 0.4.2 setup itself is the check that it closes only the launcher.

---

<!-- 0.4.1 -->
Unknow Launcher 0.4.1 fixes the mod tools found after 0.4.0: a CurseForge download now finds a build for the instance instead of answering "no file", the check covers the mods it identifies on the same pass, a failed update can no longer lose the installed jar, and the review that prepares "Update all" no longer waits a provider round trip per mod.

## Fixed

- **Mods identified during the scan are checked too.** The list of mods with a provider was taken before the online lookup and never rebuilt, so a jar identified by hash in that same scan was skipped by the newest-build check (it stayed *Unknown* until the next run, and the footer counted one mod less). `src/main/modtools/scan.ts` rebuilds it after identification, also skipping sources with `confidence: 'none'`, which have nowhere to check.
- **A failed update puts the installed jar back.** Applying a replacement moved the old file to the trash and only then downloaded the new build; if the download, its SHA-1 or the content row failed, the mod was gone from the folder until Undo. The change is now rolled back (`restoreMoved` in `src/main/modtools/fsio.ts`, `rollbackReplacement` in `src/main/modtools/index.ts`) and the journal entry is dropped, so Undo does not try to restore it twice.
- **Update all no longer resolves downloads one at a time.** The plan awaited each provider answer before asking the next; with 30 outdated mods the review took longer than the downloads. Four are resolved at a time and the plan keeps the scan order (`clean.ts`, `updates.ts`).
- **The Update plan checks for builds even with the setting off.** The Mods tab always checks, but the review behind **Update** respected `modtoolsCheckUpdates`; with it disabled the tab listed updates and the plan answered "Every mod is already up to date".
- **A single missing project no longer disables CurseForge.** Any error, including a 404 for one removed project, started the 60-second cooldown for every request. Only network errors, 5xx and 429 do now (`src/main/providers.ts`).
- **Pack updates download the archive once.** The cache file name included a random id, so reading the same pack twice (mods, then overrides) downloaded it again. The name is now deterministic per version (`modpackUpdate.ts`).
- **Deleting a screenshot cannot delete another file.** When the path guard rejected the request, the old fallback removed the absolute path the renderer sent. It now deletes only files inside the instance and only images (`src/main/instances.ts`).
- **Watcher startup queue runs once.** Every settings save restarted a second stagger chain over the queue; there is now one chain that consumes the queue (`src/main/contentWatch.ts`).
- **CurseForge no longer answers "no file" for projects that have files.** The listing asked the proxy for an exact Minecraft version + loader pair; when that pair was missing the answer was an empty list and the install failed with "No compatible file was found". It now retries without filters, keeps only files for the instance loader and lets `findCompatibleFile` pick the closest build — the same relaxed retry Modrinth already had. Quilt and Legacy Fabric accept `Fabric`-tagged builds, and `1.21` / `1.21.1` spellings match each other (`cfLoaderOk` / `cfVersionOk` in `src/main/providers.ts`).
- **Choosing an old CurseForge build installs that build.** `getContentFile` used the newest-50 listing and fell back to `files[0]`, so a file id outside that window silently installed a different version. It now uses the proxy's single-file route and refuses instead of guessing (`cfFile`).
- **The error left says what is missing.** When a project really has no file for the instance loader, the message names the project, the Minecraft version and the loader instead of "No compatible file was found for this instance."

## Tests

- `npm test` runs 67 checks. The new ones verify that a failed replacement restores the original jar and refuses a path outside the instance, and that the CurseForge filters accept Fabric-tagged builds for Quilt/Legacy Fabric and match `1.21` with `1.21.1`.

---

<!-- 0.4.0 -->
Unknow Launcher 0.4.0 makes the Mods tab usable the moment it opens and the updates themselves much faster: the list is painted from disk while the check runs, every status fills in as its provider answers, each mod can be updated on its own, and the download batch no longer asks the provider twice per file. The Screenshots tab now follows its folder too.

## Added

- **Live update results.** `modtools:updates-progress` streams partial rows: the folder (names, versions, pins, compatibility) appears immediately and each row switches from *Checking…* to *Up to date* or *Update* as its answer arrives. The footer shows `checking 12/87`, and pressing Refresh or opening another tab no longer blanks the table you were reading.
- **Update one mod.** Each row with an update has its own download button next to the version, so a single mod no longer needs the full *Update all* dialog. It uses the same review, snapshot and Undo as the batch.
- **Screenshots follow the folder.** F2 in game or an image copied from the explorer refreshes the Screenshots tab on its own (`instances:screenshots-changed`), with the same debounce and ignore list as the content watcher.

## Changed

- **Batched, bounded checks.** The newest-build lookup ran one request per mod without any limit; a 200-mod folder opened 200 sockets at once and the proxy answered slower for every one of them. It now runs 6 at a time (`pool` in `src/main/modtools/scan.ts`) and streams results every 250 ms.
- **"Update all" downloads three at a time** instead of one after another. A 30-mod update is now a batch, not a queue.
- **No repeated provider calls per update.** The plan already resolved the URL, SHA-1 and size of every new build, yet applying it asked the provider again for the project and the file. The replacement is now downloaded straight from the planned URL, and the content row is rewritten with the new file name, version and project (`recordContentUpdate` in `src/main/instances.ts`), so the Content tab keeps the icon and provider instead of degrading to *local file*.

## Fixed

- **CurseForge being down no longer means waiting for every mod.** After one real failure the provider is skipped for a minute and the check finishes with Modrinth data and a clear warning, instead of each of 200 mods timing out on its own.
- **Duplicate requests are shared.** Two mods asking for the same project (a mod and its dependency) now join the single request in flight; the on-disk API cache is also trimmed so it cannot grow forever.
- **Release channel is part of the cache key.** Switching between release/beta/alpha could reuse the previous channel's answer.

## Tests

- `npm test` runs 64 checks. The new ones verify that a known mod reports *checking* until its build is resolved, that a local jar never shows *checking*, and that the folder is streamed before hashing or the network.

---

<!-- 0.3.9 -->
Unknow Launcher 0.3.9 fixes the edges of the automatic file detection added in 0.3.8: deleted and renamed files now leave the list, a `.jar` ↔ `.jar.disabled` rename keeps its row instead of duplicating it, edited files refresh their size and date, Refresh works with detection turned off, and the "Detected N new mods" notice is actually shown.

## Fixed

- **Deleted files leave the list.** The keys of vanished rows were read from the index *after* those rows had been pruned, so the renderer received an empty list and kept showing a file that no longer existed. They are now collected from the rows the table had before the change (`removedRowKeys` in `src/shared/contentDiff.ts`), and the removal animates out as intended.
- **Renaming a jar keeps one row.** Renaming `x.jar` to `x.jar.disabled` from the explorer (or back) used to leave the tracked row plus a second placeholder built from the folder scan. The rename is now applied to the existing row first — file name, path, enabled flag, size and date — so the list shows one file and the toggle matches disk. Every rename is written to `launcher.log`.
- **Modified files update.** A jar replaced or re-signed in place keeps its row but now refreshes its size and modified date, which the file details dialog shows.
- **Refresh no longer depends on the watcher.** With "Detect file changes automatically" off, the Refresh button used to do nothing in the main process. It now reconciles and prunes every content folder anyway, so deleted files disappear and new ones appear even with detection disabled.
- **The external-change notice appears.** `Detected 3 new mods` was calculated but no screen listened for it. The instance page now shows it as one quiet line for five seconds, and it disappears on its own without a modal or a reload.
- **Detection is faster.** The debounce dropped to 350 ms and the settle retry to 250 ms: a jar copied from the explorer reached the list in **942 ms** in the test suite, measured on a real folder, while a file written in two steps is still not reported until it stops growing.

## Tests

- `npm test` now runs 62 checks. The new ones cover the deletion that arrives after the index was pruned (the reported keys drop the row from the list), a renamed row keeping its key instead of being dropped, and rows of another content type never being removed. The watcher test also measures the copy latency and fails if a copied jar takes more than two seconds to appear.

---
<!-- 0.3.8 -->
Unknow Launcher 0.3.8 makes the content list follow the folder on its own: a jar copied from the explorer, a pack installed in game or a file deleted by hand appears (or disappears) in the list without pressing Refresh. Clicking a mod, resource pack, shader or data pack now opens its page.

## Added

- **Automatic file detection.** One central watcher (`src/main/contentWatch.ts`) follows `mods/`, `resourcepacks/`, `shaderpacks/`, `datapacks/` and `saves/` for every instance, with the open instance first. It reports added, deleted, renamed and modified files, pairs `.jar` ↔ `.jar.disabled` as a rename, ignores `.tmp`, `.part`, `.crdownload`, `Thumbs.db`, `desktop.ini` and `.unknow-trash/`, and watches the parent folder when a folder does not exist yet, so `shaderpacks/` starts being detected the moment it is created.
- **Batched updates.** A 500 ms debounce groups a burst (30 files copied at once is one update) and a write is never read until it stops growing, so a half-copied jar is not listed.
- **Incremental list updates.** The renderer merges the differences in place: no full reload, no lost scroll, filter, search or selection. New rows highlight briefly (disabled with "Reduce animations"), removed rows fade out, and the row appears immediately while its metadata is analysed in the background ("Analyzing…"). Tab counters, Technical detail, the health bar and "Update all" all read the same inventory, so the count always equals the rows.
- **Click for details.** Clicking the name of an installed file opens its CurseForge/Modrinth page. Files copied by hand, with no provider, open a details dialog with type, folder, size, date and state. In the Mods tab the same click shows file, version, status, compatibility and mod id, with a shortcut to the project page.
- **Quiet notice and tab marker.** External changes show a one-line notice ("Detected 3 new mods"). If another tab is open (Logs, Screenshots), Content gets a dot and its counters update; opening it shows the finished list.
- **Settings:** "Detect file changes automatically" (on by default) and "Backup scan every N seconds" (default 10 s, only while an instance is open, for OneDrive or network folders). Both are searchable in Settings.

## Changed

- **Refresh is now a forced full rescan.** It ignores the debounce and logs any difference the watcher did not report, which makes watcher failures visible in `launcher.log`.
- **Watchers outlive the game view.** They are released when the instance is deleted or the launcher quits, so no open handle can block a delete or the installer again. The cleanup before an update closes every watcher.
- **Pending restart stays mod-only.** A mod copied into `mods/` with the game open shows "Pending restart" in the Mods tab too; resource packs, shaders, data packs and worlds appear normally.
- **One row per file.** A provider entry now always replaces the folder placeholder for the same file, so installing from the launcher cannot leave two rows for one jar.

## Fixed

- The list no longer needs Refresh after an install, a copy from the explorer, a delete, a rename or a file created by Minecraft itself.

## Tests

- `npm test` now runs 59 checks. 16 are new: the snapshot diff (addition, 30 files as one batch, deletion, `.jar` ↔ `.jar.disabled` rename, rename by fingerprint, modification, ignored files), the in-place merge (no duplicates when installing, placeholder replaced by the provider row, removed row disappears, order kept), and the real watcher against a temp folder (a jar copied in appears by itself, a 30-file burst is one event, a `shaderpacks/` folder created later is picked up, a new world folder is detected, a deleted jar is reported, closing the view releases every handle, and a jar written in two steps is not reported until it stops growing).

---
<!-- 0.3.7 -->
Unknow Launcher 0.3.7 makes updates install over an existing copy again, and limits "Pending restart" to mods: resource packs, shaders, data packs and worlds are now installed normally while the game is open.

## Fixed

- **The setup no longer fails with "Failed to uninstall old application files ...: 2".** When electron-builder replaces an installed copy it first runs the previous uninstaller, which aborts with code 2 if it cannot rename the install folder — a launcher left running (even in the tray), a locked `.exe`/`.asar`, antivirus or OneDrive. The installer now closes the launcher and the standalone updater before touching files, and if the old uninstaller still fails it removes the previous install folder itself and continues instead of stopping. `appId` and the NSIS `guid` are pinned so an installed build is always recognised. User data is untouched: instances, accounts, backups and settings live in `%APPDATA%\Unknow Launcher`, outside the install folder.
- **A clean shutdown before updating.** The updater now cancels active downloads, releases the file watchers, closes live-agent sessions and removes the tray icon before `quitAndInstall`, so the app no longer holds its own files open.
- **"Pending restart" only applies to mods.** Installing a resource pack, shader, data pack or world with the game open used to show "Pending restart" for content the game loads on its own. A single table (`src/shared/contentTypes.ts`) now defines each type; only mods set `requiresRestart`. The banner counts mods only, the label is decided per file (a new pack never inherits a pending mod's state), and the flag clears when the game closes.

## Added

- **A short hint after installing a pack while the game runs**: F3+T for resource packs, the shader screen for shaders, `/reload` for data packs.
- **Installer log** at `%TEMP%\unknow-launcher-setup.log`, written by `build/installer.nsh`, listing the launcher processes closed and whether the previous uninstaller returned an error.

---

Unknow Launcher 0.3.6 fixes the health score that reported 75 % on a folder with no problems, turns the Tasks panel into one card per operation, and lets several mods, packs and shaders install at the same time without blocking each other.

## Fixed

- **Health no longer lies.** The score counted duplicates, broken jars and declared conflicts as unhealthy while the Technical detail only showed healthy, incompatible, unverified and missing-dependency badges — so a duplicate read as "3 of 4, 75 %" with every visible counter at zero. Every mod now falls into exactly one bucket (`healthy`, `outdated`, `incompatible`, `unverified`, `missing_deps`, `broken`, `duplicate`, `local`, `pinned`), the buckets always add up to the total (a mismatch is logged as an error and counted as unverified), and health is mods without problems over the total. Local and pinned mods do not lower it. With no mods it shows "—" instead of 0 % or 100 %.
- **The bar explains itself.** The single-colour progress bar is replaced by a segmented bar: green for fine mods, amber for updates, red for incompatible, broken, duplicate or missing-dependency mods, grey for unverified ones. Every segment is a real count, a small legend sits underneath, and the "Why?" button lists each mod that lowers the score with its reason.
- **One source of truth.** Technical detail, Clean mods and the Mods tab all read the same scan summary, so their percentages cannot disagree.
- **Tasks no longer stick at 100 %.** An install ended at "1/1, Xaero's Minimap installed" without ever emitting its final event, so the spinner and "+1 tasks" stayed forever. Installs now report through a counter that emits one explicit finish when the last one ends, errors and cancellations also leave the bar, and a watchdog marks a task that stops reporting for 150 seconds as failed with "Ver log".
- **No more duplicate task cards.** A pipeline that reports several phases (loader, game files, mods) reuses its card for 90 seconds instead of pushing a second "Preparing Instance".
- **Mods counter matches the list.** The badge was read from the old content index while the rows came from the scan. The Mods tab now owns its count, and the list reloads when an install finishes or the folder changes instead of blanking out.

## Added

- **Parallel installs.** The install buttons are per project: starting one no longer disables the rest. Downloads share a pool (4 by default, 1–8 in Settings) with at most two connections per host, the same project and file share one download, and two installs of the same project cannot duplicate a file. Installing in two instances at once works too.
- **Install N selected** in Browse: tick several projects in the list view and install them all at once while you keep browsing.
- **Fine-grained locks.** Clean mods, Update all, migration and pack updates take the instance folder exclusively: running installs finish first, new ones wait with "Waiting for ... to finish" in the task log.
- **Cleaner Tasks panel.** One card per operation with the current step and "x of y" counters, completed cards shrink to a single line, and the header shows how many are running plus Clear and close. At most five cards are visible, with "Show N more".
- **Auto-dismiss.** Successful cards leave five seconds after they finish with a soft exit animation; the countdown pauses while the pointer is over the panel and restarts when it leaves. Errors and cancellations stay until you clear them, and nothing is deleted from the Downloads page, which keeps the full history and logs.
- **Animations** for the task panel, its cards (in and out) and the health bar segments, all disabled when "Reduce animations" is on.

## Tests

- `npm test` now runs 41 checks: the four-mod golden Fabric 26.3 case, nested jars, `provides`, Forge/NeoForge/`mcmod.info`, Quilt and Legacy Fabric, the range matrix, real incompatibilities and duplicates, plus the health buckets (100 % green, 75 % amber for an update, 75 % red for an incompatibility, 75 % grey for an unverified mod, 0 mods → "—", local and pinned staying at 100 %, bucket sum equals total) and the task service (four downloads of one operation produce one card, finish always reaches done at 100 %, a new phase reuses the card, a stalled task becomes an error).
