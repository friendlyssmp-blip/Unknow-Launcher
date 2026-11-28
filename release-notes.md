Unknow Launcher 0.3.4 adds two tools that work directly on an instance's mods folder: **Clean mods** and **Update modpack**. Both are a review first, a snapshot before touching anything, and Undo afterwards.

## Added

- **Clean mods**, from the instance context menu, the Mods tab or the command palette. It reads every jar without extracting it — `fabric.mod.json`, `quilt.mod.json`, `META-INF/neoforge.mods.toml`, `META-INF/mods.toml` and old `mcmod.info` — and proposes duplicates (keeping the newest copy), incompatible mods (other loader or other Minecraft version), outdated builds, missing required dependencies, declared conflicts and broken files. Duplicates and incompatibilities are ticked, broken jars are only reported, and local files are never touched. Every row is a checkbox: the plan is a dry run until you press Apply.
- **Update modpack** with two modes. *Update to a new pack version* compares the changelog and the file list of the version you pick against the one the pack shipped before, so only files the pack owns move; overrides that would overwrite something you edited arrive unchecked. *Migrate to another Minecraft version* checks every mod on Modrinth and CurseForge for a build of the target version and loader (Quilt also accepts Fabric), falls back to the other provider, and by default creates a new instance instead of touching the original, with optional worlds, configs, resource packs and shaders.
- **Mod identity**: SHA-1 and SHA-512 in batches of 100 for Modrinth, CurseForge's murmur2 fingerprint over whitespace-stripped bytes, then a name search marked as an approximate match. Hashing runs in a worker thread, and a hashes/API cache keyed by path, size and modification time keeps the second scan fast.
- **Dependency and conflict resolver**: missing required mods are looked up and installed, and a declared conflict is only accepted as solved when the candidate build is downloaded and really drops the break without adding one, up to 8 alternatives.
- **Settings > Mod tools**: release channel, snapshots on/off and how many to keep, automatic dependency and conflict resolution, update checks while cleaning, the review step, and a mod cache reset. All of it is in the searchable settings index and the palette.
- **Undo everywhere**: removed and replaced files go to `.unknow-trash/` inside the instance, a journal records the operation, and the report and the recent-runs list both offer Undo. Snapshots go to the backups folder as `<instance>-mods-<date>.zip`, so they follow the existing "delete instance backups" choice.

## Changed

- The instance page keeps its Play menu and gains Clean mods and Update modpack above Instance settings; the Mods tab shows both as buttons. They stay disabled with the reason visible while the game runs, and for Vanilla instances.
- Duplicating an instance now re-keys the mod tools manifest for the copy and drops its history, so the copy never points at the original's files.
- Version comparison understands both schemes: "26.3" accepts mods published for 26.3 and 26.3.x, while 1.12.2 does not accept a 1.21 build.
