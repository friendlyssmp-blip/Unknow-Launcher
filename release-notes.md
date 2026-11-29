<!-- 0.6.2 -->
Unknow Launcher 0.6.2 fixes the freezes that appeared while the launcher read a mods folder: scanning, refreshing and installing content no longer block the window for seconds, and the launcher stops rescanning the same folder several times at once.

## Fixed

- **The window no longer freezes while mods are read.** The scanner opened every jar back to back in one uninterrupted block; on a 68-mod instance that block lasted seconds and Windows painted the window as not responding. The scan now hands the thread back between two jars, so the interface keeps drawing and answering clicks while the folder is read.
- **Measured:** with a folder of 60 jars (2 MB each, with an icon and a nested jar), the read used to be a single **276 ms** block; it is now at most **12 ms** per jar. Real jars are larger, which is why the same code produced multi-second stalls in the log (peak 2.9 s).
- **One scan at a time.** A refresh, a content change and the Mods tab could each start their own read of the same folder. Requests now share the scan that is already running instead of adding a second one.
- **The Mods tab waits for an install to finish.** Every file an install writes used to trigger a full re-check; the table now refreshes once when the task ends.
- **Hashing no longer blocks when the worker is unavailable.** The fallback path reads and hashes the files on the main thread, and it now yields between two files as well.
- **Nested jars are capped per mod.** Fabric API-style jars ship dozens of inner jars; a mod with hundreds of megabytes inside could exhaust memory during a scan. Reading stops at 24 MB per mod and the log says why.
- **The launcher no longer reloads a window because the main process is busy.** The recovery that reloaded a frozen interface after eight seconds now waits for the main process to catch up first, since reloading only threw away the page and did not fix the freeze. It is also limited to two attempts and every attempt is logged.

## Tests

- `npm test` runs 104 checks, including a new one that fails if the scan parses a folder without giving the event loop a turn.
- `npm run typecheck`, `npm run lint` and `npm run build` pass.
- The fix was not watched on a desktop session from this environment; the numbers above come from a scripted scan of generated jars plus the lag entries in the 0.6.1 log.
