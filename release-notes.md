Unknow Launcher 0.3.5 fixes the mod scanner that marked working Fabric mods as incompatible, adds a review-first update flow to the Mods tab, and gives every long-running operation one shared progress bar.

## Fixed

- **Clean mods no longer flags working mods.** On Fabric 26.3 it reported three of four mods as incompatible and nine dependencies as missing. Four separate causes were fixed: jars shipped inside `META-INF/jars` (Fabric API's own modules) are read and count as installed; `provides` aliases satisfy dependencies; the Minecraft range reader understands the ranges mods really declare (`>=26.3- <26.4-`, `>=26.3-beta.2`, `~26.3`, Maven brackets, `1.20.x`); and "outdated" is decided by build identity (version id and SHA-1) instead of comparing the provider's display name with the jar's version.
- **No evidence means unknown, never incompatible.** A mod that does not declare a Minecraft version is shown as unverified and is never preselected for removal. The same applies to files the launcher installed and that are up to date, and to unreadable ranges.
- **Health is healthy mods over the total**, as the review screen says, instead of a penalty score that could read 16 % for a working folder.

## Added

- **Update status per mod in Content > Mods.** Every mod shows *Up to date*, *Update* with the current → new version, *Local*, *Pinned*, *Checking…* or *Error*. Checks run automatically when the instance opens and when its Minecraft version or loader changes, and are cached for ten minutes; the refresh button forces a new check.
- **Update all (N)** opens the same review list as Clean mods: a snapshot is taken first, replaced files go to the trash, the download is verified, and Undo is offered after it finishes. Pinned, local and disabled mods are left alone with the reason visible. The button reads *All up to date* and stays disabled when there is nothing to do. Vanilla instances keep the Mods tab hidden as before.
- **Technical detail per instance**: for each jar, the compatibility verdict and the evidence behind it (declared range, listed versions or none), `provides`, the bundled jars found inside, and every dependency with the file that satisfies it.
- **Pins and enable/disable in the Mods tab**, using the same jar rename the launcher always used, so the folder and the list never disagree.
- **A global task service.** Game launches, Java runtimes, loader installs, content downloads, mod scans and mod updates now report through one service. A compact bar shows the current task with percent, detail and ETA, expands into a panel with every task, and offers Cancel and the task log. It respects reduced animations and the theme, throttle events to about ten per second, never lets a percentage move backwards, and always closes a task in `finally`.
- **Taskbar progress** on Windows (`win.setProgressBar`), including an indeterminate state for operations without a known total.
- **Downloads page** with running tasks, transfers, history and per-task logs. The instance page's old *Running Forge installer...* line is replaced by that instance's real task with percent and ETA.
- **Stale tasks from a previous session are marked interrupted at startup**, so a crash can no longer leave the bar spinning forever.

## Tests

- `npm test` bundles the real main-process modules with esbuild and runs them in Node against generated jars. It covers the Fabric 26.3 golden case (four mods, no incompatibility, no missing dependency, no removal, 100 % health), nested jars, `provides`, Forge `mods.toml`, NeoForge `neoforge.mods.toml`, old `mcmod.info`, Quilt and Legacy Fabric acceptance, the range matrix (`1.20.1`, `1.21.11`, `26.3`, `26.3.1`, snapshots), a real incompatibility, a real duplicate, and identity-based outdated detection.

## Changed

- The Mods tab reads the mod tools scan as its single source of truth; the old content-index update check keeps working for resource packs, shaders and data packs.
- Loader manifests are read once per scan and cached in the mod tools manifest, so opening the tab a second time stays fast.
