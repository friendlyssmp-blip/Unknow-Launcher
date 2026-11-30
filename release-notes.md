<!-- 0.7.3 -->
Unknow Launcher 0.7.3 is a correction round for the mods tab: the list is grouped and reachable by right-click, mod icons load from the jar itself, the update dialog opens instantly, and a large scan no longer locks the launcher or blanks the background.

## Changed

- **Updates available on top.** The mods list groups rows under **Updates available (N)** and **Everything else (M)** instead of hiding them behind a sort option. The rest stays alphabetical, and **All / Updates / Local** filter the same list.
- **Row actions on right-click.** Update, enable/disable, details, **Show in folder**, **Copy file name** and delete moved from the `⋯` menu to the right-click menu, in mods and in every content table. The footer says *right-click a mod for actions*.
- **No more Pinned.** The pinned rows and their stored state were removed everywhere, including the filters and the health bar. Older manifests are migrated on read, so nothing breaks for existing installs.
- **Update mods is a dialog of its own.** Header, search box, **All / Selected**, select all/none, real icon, file name, `7.2.7 → 7.2.8` chips, release channel, size, a collapsible changelog, per-mod progress, and a footer that reports *3 of 5 selected · 12.4 MB* and updates **Update 3 mods**. It opens from the last scan kept in memory instead of rescanning, and the summary at the end offers **Undo**.
- **Duplicate copies are handled.** When an update would land next to an older jar of the same mod, the row is blocked and offers **Remove old copy and update**, which sends the old file to the trash so Undo still works.

## Fixed

- **Mod icons came from the wrong place, or not at all.** The icon is read from the jar's own `icon` entry at any size up to 2 MB, then from the conventional asset paths, then from the project logo. Remote logos are downloaded by the main process with a User-Agent of its own, cached on disk and served through `unknow://`, so the renderer never hits a CDN directly. A generated letter is the last resort, and a broken image degrades to it instead of showing a broken frame.
- **A scan blocked the whole launcher.** Parsing and hashing now run in a worker (with an inline fallback if the worker cannot start), no `fs.*Sync` and no heavy JSON work stays on the main thread, and progress is emitted at most ten times per second. In the reference folder (73 jars, 110 MB) the scan is 1,587 ms of parse time total, worst file 199 ms — previously `snapshotMods` alone logged a 15 s main-process lag.
- **Tab and footer counts disagreed.** There is now one source of truth: a rescan no longer overwrites the count reported by a scan that finished later (80 vs 73 in the reported case).
- **Mod icons disappeared above 256 KB.** The icon size limit went from 256 KB to 2 MB, which is why skins with large icons fell back to a letter before. All 73 jars in the test folder now resolve an icon.
- **CurseForge errors surfaced as empty screens.** Requests retry with backoff, each route has its own cooldown, at most three run at a time, searches are cached for five minutes, and a failed search falls back to the saved results with *CurseForge is slow right now, showing saved results.* Images are prefetched through the same path.

## Added

- **Reduce the background automatically** in Settings → Appearance. An animated background now asks for its own frame budget and pauses the extra layers while you scroll, when the window is unfocused, and — with this setting on — whenever the measured frame rate drops below 40 FPS. A toast offers **Turn off**.
- The launcher log now records `getGPUFeatureStatus()` once per run, so a slow UI can be diagnosed from the log instead of guessed at.
- An unresponsive window is detected and recovered: the main process logs it, the background saver pauses, and the UI comes back when the window answers again.

## Checks

- `npm run typecheck` (main, preload, renderer), `npm test` (136 checks) and `npm run build` pass.
- Scan benchmark on a real `mods` folder with 73 jars (110 MB): 1,587 ms to parse all of them, worst file 199 ms (`fabric-language-kotlin-1.14.2+kotlin.2.4.21.jar`), and 73/73 icons resolved, including `skinlayers3d` whose `icon.png` is 350,408 bytes.
- Not verified from this environment: on-screen frame rate with the window open (the 60 FPS / <100 ms targets were measured through timers only), and the new settings toggle, dialog and right-click menus were not driven by hand. They need a pass on a machine with a real instance.
