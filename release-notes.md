<!-- 0.8.0 -->
Unknow Launcher 0.8.0 replaces the four separate mod actions with one Mod Manager, and makes an update leave the folder exactly as it should: one jar per mod, and nothing in the trash that Undo cannot bring back.

## Changed

- **One Mod Manager.** Clean mods, Technical detail, Solve incompatible mods and Update modpack are now five tabs of one panel: **Overview, Updates, Clean, Compatibility and Modpack**. Every tab reads the same analysis, so the list, the counters, the health bar and the tabs can no longer disagree. The old entry points open the matching tab.
- **One main button.** The mods list has a single **Mod Manager** button with a findings badge, plus a contextual **Update all (N)**. Right-click keeps the per-row actions.
- **Fix everything safe.** A guided **Scan → Review → Apply** flow that applies only compatible updates and exact duplicate removals, with a review first and Undo afterwards.
- **Duplicates are found by the mod itself.** Copies are grouped by the mod id inside the jar plus its loader, or by an identical file hash. The provider project is no longer an identity, so one mod matched by CurseForge and by Modrinth is one mod instead of two.
- **Disabled copies are shown as such.** A `.jar.disabled` next to its active jar is listed as **disabled copy** and is never removed as a duplicate.
- **One compatibility matcher.** Ranges, `26.3.x` lines, patch releases, Maven ranges and loader tags are read by the same code everywhere.

## Fixed

- **A second jar next to the one it was replacing.** The installed file was looked up by `provider:projectId`, so installing the same mod through the other provider wrote a copy beside the old one (Placeholder API 3.2.0 next to 3.1.0, Sodium `+mc26.3` next to `-mc26.3`). It is now matched by the mod id, and after every review the folder is read again locally: a leftover copy is reported and moved to the trash.
- **Undo could delete the only copy.** Undo restored what it could and then removed the trash anyway. It now keeps the trash and stops with a clear message when a file cannot be restored, and a journal with no files left no longer offers Undo.
- **A replacement was not verified.** The download used to land in `mods/` directly. It now downloads to `.unknow-tmp/`, checks size, SHA-1 and the mod id, moves the old jar to the trash, renames the new one in, checks the folder, and rolls back on any failure. The folder watcher pauses during the swap, so it never reports the old file leaving and the new one arriving as two changes.
- **An empty provider answer was cached for six hours**, which is why a mod could say "No build for this Minecraft version" for the rest of the session. Empty answers are now kept for a minute.
- **A build for another Minecraft version could be installed.** The provider path compared versions exactly and fell back to the newest file overall. It now uses the same matcher as the Mod Manager and returns nothing when there is no compatible build.
- **Health.** A disabled copy is its own grey bucket and does not lower the score; every mod still falls in exactly one bucket, and the sum is checked by a test.

## Checks

- `npm run typecheck` (main, preload, renderer), `npm test` (**145 checks**, 9 of them new for duplicate identity, disabled copies, leftovers and the bucket invariant) and `npm run build` pass.
- The audit ran against a real Fabric 26.3 instance: 74 jars on disk, 74 manifest entries, 74 content rows, no orphan rows, no temporary files.
- Not verified from this environment: the Mod Manager was not driven on screen, so its layout and the new tab badges still need a pass on a machine with a real instance; the 0.8.0 installer is built by CI and was not executed here.
