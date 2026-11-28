Unknow Launcher 0.3.3 stops the stuck installer message, brings Legacy Fabric starter mods back and gives the launcher its own identity instead of a CurseForge clone.

## Fixed

- Instance creation, repair and launch now close the progress task explicitly. "Running Forge installer..." no longer stays on screen after the installer exits: the bar disappears, the instance is refreshed with the installed loader and a toast reports success, or the failure with its message.
- The Forge and NeoForge installers log their exit code, signal and output tail, keep the 10 minute timeout and settle on the process close event, so a failed install is diagnosable from `launcher.log`.
- A crash or forced close no longer leaves an instance stuck on Preparing or Launching. Orphaned install state is cleared at startup, and games that really survived a restart are still adopted.
- Legacy Fabric instances get their starter mods again. Modrinth tags those builds as `legacy-fabric` or `ornithe`, so a loader-filtered version query could return nothing and the download was skipped silently; it now retries without the loader filter. The project, chosen file, destination and result are logged, and a mod with no build for that Minecraft version is reported in the creation toast instead of vanishing.
- The Mods, Resource Packs, Shaders and Data Packs tabs also list files that exist in the instance folder but were never tracked, so the list matches the disk.

## Added

- Settings search above the sidebar: fuzzy, typo tolerant, bilingual (RAM/memoria, tema/color, cuenta, tecla) and grouped by category. Results highlight the match and jump to the option, scrolling to it and flashing it. Ctrl+F focuses the search, Enter opens the first result and an empty state suggests categories.
- A central settings index (id, category, title, description, keywords) so new options are searchable by adding one entry.
- Drag and drop between groups on My Instances: drop a card on a group header to move it, or on Ungrouped to clear every group. The target highlights while dragging, and "Move to group" lists the real groups with color and icon as the keyboard and screen-reader alternative.
- The Create instance dialog now shows a group list with colors and icons, a "No group" option and a quick inline group creator that selects what it just made.
- Deleting an instance from its page or a card offers a "Delete instance backups" checkbox, on by default, with a size, mod and world summary, retry and open-folder recovery.
- A Keybinds category documenting the shortcuts that actually exist.

## Changed

- New navigation: a single collapsible sidebar grouped as Play, Explore, Personalize and System replaces the icon rail plus the duplicate row of page tabs. The collapsed state is remembered and narrow windows collapse automatically.
- New visual identity from the logo: warm near-black surfaces, gold highlights, a display face for headings, and colors, radii, shadows, spacing, type and motion defined once in a theme file and published as CSS variables. Focus rings are global so keyboard navigation is always visible.
- Home is the hub: a large Play button for the last instance, account and update state, recent instances, quick access, popular modpacks and news.
- Instance cards always show the Play button instead of revealing it on hover, and the instance header shows the banner instead of blurring it away.
- Capes and saved skins are compact fixed-width tiles with contained pixel-art previews instead of stretched full-width blocks.
- The top bar is a command palette trigger; the palette searches instances, settings and projects (Ctrl+K).
