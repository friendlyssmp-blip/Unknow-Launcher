<!-- 0.7.0 -->
Unknow Launcher 0.7.0 replaces the settings screen, adds a Storage section that shows what the launcher keeps on disk, and moves the interface from violet to a midnight blue identity lit by a moon and stars.

## Added

- **Storage.** A new settings section measures the disk usage of the launcher and splits it into nine categories: instances, shared game files, Java runtimes, caches, backups, logs, trash, the app itself and everything else. The bar is segmented, every instance is listed with its size, sortable by name or size and expandable to its own folders, and each row can open its folder or clean only its caches.
- **Clean up with a preview.** Selecting categories shows exactly what will be deleted, how many files and how many bytes, before anything is removed. Emptying the trash and pruning old backups follow the backup limit you set.
- **A scan you can watch.** The measurement runs on its own worker thread and reports its phase and the instance it is reading ("Scanning instances 3/12"), so the window keeps answering clicks and animations. A scan can be cancelled, and the last result is cached with the date of the last scan so reopening the section is instant.
- **Storage details that matter.** Symlinks and hardlinks are counted once, protected folders are never touched, and a folder that refuses to be read is reported in a list of skipped paths instead of failing the scan. Locations are listed with a warning when they live inside OneDrive, where cleaning is slower and files may be locked.
- **Settings, rebuilt.** The old single-file screen was replaced by eleven sections — General, Appearance, Java & memory, Game, Content & downloads, Storage, Accounts, Network, Advanced, Updates and About — with a consistent layout, a section index, real loading and error states, and human-readable messages instead of stack traces.
- **Search that understands what you meant.** The settings search indexes all 64 options with synonyms in English and Spanish and tolerates accents and small typos, so "memoria", "ram", "aspecto" or "descargas" land on the right option. Settings also appear in the Ctrl+K palette.
- **Reset per option and per section.** Every option has its own reset, each section can be restored in one step, and a discrete "Saved" indicator confirms each write without a modal.
- **Export and Import.** Settings can be written to a file and read back, with the same validation the launcher applies to its own settings file.
- **Background controls.** Moon, star density, star brightness, background intensity, a static background and pausing the animation while a game is running are all real options now, and they apply live.

## Changed

- **New identity.** The violet palette is gone: the interface is midnight blue over near-black, with `#04060D` as background, `#4C7DFF` as accent and four presets — Midnight, Deep Ocean, Obsidian and Custom. Every gradient, badge, group colour and loader badge follows the new tokens, and switching presets repaints the window immediately.
- **A background worth looking at.** The moon sits in the top right, partially outside the window, with halos and craters, slow drift and parallax. Three layers of stars, cross stars, constellations and meteors every five to thirteen seconds, blue auroras and a vignette finish it. Only transform and opacity are animated, and "Reduce motion" turns the movement off.
- **Settings on disk are versioned.** The file is now schema version 2. A file written by an older build is migrated on read: retired keys are dropped, values are clamped to their ranges, and old theme ids (violeta, magenta, medianoche, orquidea, ultravioleta) become their blue equivalents instead of showing a violet window.
- **Groups keep working.** Colours saved while the launcher was violet are remapped to the nearest blue on read, so no group turns magenta after the update.
- **Readable text.** The muted text colour was raised to a 5.6:1 contrast ratio against elevated surfaces; the dimmer tone is now only used for decoration and disabled labels.
- **The proxy is actually used.** The proxy field used to be stored and ignored. It is now applied to the default session at startup and whenever the value changes.

## Removed

- **Two settings that did nothing.** `autoBackup` and `autoUpdate` duplicated `maxBackups` and `autoInstallUpdates` and were never read. The backup limit is kept and is now exposed in Storage, next to the backups it controls.

## Fixed

- Colour conversion returned lowercase hex, so a repainted accent could disagree with the stored token; it now always returns uppercase.
- Migrating a violet theme kept the violet accent on top of the blue surfaces, which produced a mixed palette; the accent is now migrated with the theme.

## Tests

- `npm test` now runs 130 checks, including three new suites: one walks every renderer and main-process source for violet identity colours, one exercises the settings schema and its migration, and one covers the storage model (category order, totals, deduplication and the OneDrive warning).
- `npm run typecheck`, `npm run lint` and `npm run build` pass, and the storage worker is emitted to `out/main/storage/worker.js`.
- The new background was not watched on a desktop session from this environment and idle CPU was not measured, so the animation budget is unverified; the visual result should be checked on a real window before the release is announced.
