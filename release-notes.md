<!-- 0.6.3 -->
Unknow Launcher 0.6.3 removes the work that made the launcher stutter while it sat idle: the background folder scan, the runtime detection and the small periodic housekeeping no longer block the main process.

## Fixed

- **The idle stutter is gone.** The content watcher compares every folder every ten seconds to catch changes the file system notification missed. That comparison read all six folders (mods, resource packs, shader packs, data packs, worlds and screenshots) in one uninterrupted pass, so on a large instance the whole launcher froze for that read even when nothing was happening. The scan now reads the folders through the background thread pool and hands the thread back between folders and between batches of files.
- **Measured:** on an instance with 660 files, one background scan used to block the main process for **117–176 ms** in a single block; the longest block is now **16–24 ms**, and the thread answers clicks, timers and IPC the whole time.
- **Changes are never lost.** A second scan that arrives while one is running (a watcher event during the ten-second pass, or a click on Refresh) is queued behind it instead of being dropped, so a file copied at that exact moment still appears when it stops growing.
- **Java detection no longer freezes startup.** Finding installed runtimes ran five registry queries, a walk through the Program Files Java folders and one `java -version` per candidate, all synchronously. Those commands now run in parallel without blocking the window, and the folder walk reads through the thread pool.
- **Less work when nothing changes.** The running game monitor no longer re-reads its file from disk every four seconds, and the tray menu is only rebuilt when the instances it lists actually changed instead of every thirty seconds.

## Tests

- `npm test` now runs 105 checks, including one that proves the background scan still compares real sizes and dates and reports a modified jar.
- `npm run typecheck`, `npm run lint` and `npm run build` pass.
- The fix was not watched on a desktop session from this environment; the numbers above come from a scripted scan of a generated 660-file instance.
