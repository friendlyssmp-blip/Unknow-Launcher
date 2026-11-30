<!-- 0.7.1 -->
Unknow Launcher 0.7.1 fixes the two things that made the Mods tab feel broken — deleting a mod and updating it — and rebuilds the list, the cleaning review, the accounts screen and the reset buttons around them.

## Fixed

- **Deleting a mod deletes it.** The table sent the file path (`mods/example.jar`) while the index was searched by provider key (`modrinth:example`), so no row matched, nothing moved to the trash and the row came back on the next scan with a success toast on top. A deletion now resolves a key, a path or a bare file name, moves the jar into the instance trash first and only then drops the row.
- **A locked jar is reported, not swallowed.** The move now retries a file Windows still holds and fails loudly. Before, the failure was logged and the index row was deleted anyway, so the mod silently disappeared from the table while staying on disk. Every path of a multi-delete reports its own result, and only the files that really reached the trash leave the list.
- **Update and Update all finish.** The mod tools take exclusive ownership of the instance while they run, and the install path they called waited for that same lock: every provider replacement and every dependency install stalled for two minutes and came back as "Another mod operation is still running" with an empty result. The internal install now runs inside the lock it already holds.
- **Icons load.** Extracted icons are copied once into `cache/mod-icons` and served through the launcher protocol instead of sending almost 2 MB of base64 in every progress flush of a 70-mod instance. Jars whose declared icon is larger than the limit (EclipseUI, 3d Skin Layers) and any icon that fails to load now draw a generated tile with the mod's initial instead of an empty checker square.
- **Duplicates with dirty version separators.** Files are joined by provider project, by the mod id inside the jar or by the file name without its version, so `0.167.0-26.3` and `0.167.0+26.3` are one build and not two strangers.

## Added

- **Solve incompatible mods.** One action lists only the mods that definitely do not support this Minecraft version or loader, applies the removal through the same snapshot, trash and Undo as every other mod operation, and can launch the game afterwards. When that game closes, the mods are checked again and the dialog returns with whatever still does not fit.

## Changed

- **The Mods list is a list of cards.** Each row carries its icon, name, file and version, the status and the actions, with a checked state that reads at a glance.
- **A floating bar for the selection.** Selecting mods brings up a bar at the bottom of the list with Enable, Disable, Delete and Clear, so the actions follow the user instead of sitting in a footer below the fold.
- **Clean mods only removes redundant files.** It now covers duplicates and builds a newer version already replaces. Incompatible mods, broken jars and missing dependencies are still reported, but never preselected for removal: cleaning the folder is not the same decision as deciding which mods the player wants.
- **Accounts are cards.** Face, provider, UUID and session state in one place, with a per-account Refresh that renews that session and a confirmation before removing an account.
- **Resets ask twice, always.** Every reset — one option, one section, caches, storage — arms a red confirm button that stays disabled for two seconds. A stray click no longer restores defaults.

## Removed

- **Reset launcher.** The settings row, its Ctrl+K entry, the IPC handler and the preload method are gone. Per-option and per-section resets remain, now behind the double confirmation above.

## Tests

- `npm test` runs 131 checks, including a new one that proves two dirty spellings of the same build are detected as one duplicate, and an updated one that proves Clean mods leaves an incompatible mod alone and points at the new action instead.
- `npm run typecheck`, `npm run lint` and `npm run build` pass.
- The release was not driven from this environment: the window, the mod list, the accounts cards and the two new confirmations were not viewed, and the delete, update and fix flows were not exercised against a real instance or a running game. Those paths are covered by the code and the scanner tests only, so they should be checked on a real window before the update is announced.
