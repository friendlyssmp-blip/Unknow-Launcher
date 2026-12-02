<!-- 0.9.4 -->
Unknow Launcher 0.9.4 is a quieter launcher: the shell and Home were rebuilt around flat surfaces, hairline borders and a 4 px rhythm, and the effects that cost the most frames are gone.

## Changed

- **Home is a dashboard, not a landing page.** Greeting with your real stats, a Continue card for the last instance, a compact instance list with a play button per row, four shortcuts and the popular modpacks. A short right column carries the launcher update, the latest Minecraft release, news and the active account.
- **A denser shell.** The title bar is 32 px, the top bar 44 px and the sidebar 202 px with 32 px rows. One accent is used for the primary action and the active item; everything else is a neutral fill.
- **Flat controls.** Buttons lost the gradient, the glow and the click ripple; badges lost their borders; modals, headings and empty states are tighter. The radius scale is now 6/8/10/12 px.
- **Progress bars are still.** The moving shimmer is gone; the fill shows the real percentage.

## Performance

- Removed the three 50 vw aurora layers that animated a 44 px blur with `screen` blending, and the halo that followed the cursor. The background is one static wash plus the existing starfield.
- The app surface is opaque, so the animated background is no longer re-composited behind every screen, and the task panel no longer uses a backdrop blur.
- Page and hover motion is limited to transform and opacity at 110–150 ms, and still follows Reduce motion.

## Checks

- `npm run typecheck`, `npm test` (**199 checks**) and `npm run build` pass.
- Not verified: the new screens were not driven on screen, so there are no screenshots yet.

<!-- 0.9.3 -->
Unknow Launcher 0.9.3 splits Export in two: **Export with code** and **Export as .zip or .mrpack**, both with the same content screen. Continue is never off screen again.

## Changed

- **Two ways out.** The three format cards are gone. The first step offers a code to paste in a chat, or a file to save; the steps read **1 Choose · 2 Content · 3 Code** or **1 Choose · 2 Content · 3 Format · 4 Download**.
- **One content screen.** Code and file share the picker (mods, resource packs, shaders, data packs, configs, options and, for files, worlds) with the same presets, search and Select all / None. The selection survives Back.
- **A pinned footer.** The dialog never grows past the window: the header and the footer stay put while only the body scrolls, so Continue and Generate code are always visible, even in a small window, with the live count and size next to Back.

## Fixed

- **Checkboxes answer.** A section box shows a dash when the selection is partial; Shift+click selects the range between two rows; Select all follows the search and None clears every section, including the rows a search is hiding.
- **The licence box works.** Ticking "Include local mods" in a .mrpack takes the local jars and clears them again when unticked.
- **All selected reads Everything.** It used to read Custom when the other sections were empty.

## Added

- **Real progress and Cancel while building a code.** A code build is now a task, with per-file counts, an honest percentage, Cancel between files and one card next to the file export.
- **A save location.** The file path offers **Choose location** with the system save dialog, and "Export another format" reuses the same selection.

## Checks

- `npm run typecheck`, `npm test` (**199 checks**, 10 new for the shared selection rules) and `npm run build` pass.
- Not verified from here: the dialog was not driven on screen and no export was written from a running launcher.

<!-- 0.9.2 -->
Unknow Launcher 0.9.2 rebuilds Export around three steps: a format, what travels inside, and a result you can read before you share it.

## Added

- **Three steps, one flow.** Code, `.zip` and `.mrpack` share the same window: **1 Format**, **2 Content**, **3 Result**, with Back, slide transitions that respect Reduce motion, and the same result card.
- **Content you actually choose.** Mods, resource packs, shaders, data packs, configs, `options.txt`/`servers.dat` and, for files, worlds. Collapsible sections with counts and sizes, presets (Everything, Mods only, Mods + configs, Custom), a search field, Select all / None and a live total.
- **Package name and version.** The name and version written into a code or a `.mrpack` are editable, and the recommended RAM can travel with the pack (off by default).
- **Expiry for short codes.** A short code never expires by default or after 7 days; the importer refuses an expired code, and the launcher that created it deletes the gist once the date passes.
- **Honest progress.** A file export runs as a task in the Tasks card, with progress per file, Cancel between files and one log line with the counts. The result lists what was written and what was skipped.
- **Export in the palette.** Ctrl+K now finds `Export — <instance>`, which opens the same dialog.

## Changed

- **One export entry point.** The instance menu says **Export…** and the page's old `.mrpack / CurseForge zip` dialog is gone; the right-click menu and the instance page open the real flow.
- **Codes carry the kind of content.** A code can name resource packs, shaders and data packs; older codes without the field still read as mods.
- **Import speaks the same language.** The tabs are **By code** and **By file**, and a short code is shown in groups of four while typing.
- **A `.zip` keeps the provider rows.** It copies the selected files and still lists online mods by id, so update checks survive an import.

## Removed

- The tags `Long code · works offline`, `Short code · GitHub` and `includes config`, the `Build code` button and the two loose checkboxes. There is still no direct or share link anywhere.

## Security

- A short code is still a private gist read with the `gist` scope only. A local jar travels only after the licence warning is ticked, and a `.mrpack` keeps it inside `overrides/`.
- The expiry list in `github-gists.json` holds gist ids and dates, never a token.

## Checks

- `npm run typecheck`, `npm test` (**184 checks**, 12 new for content kinds, package metadata, expiry, grouping and the export surface) and `npm run build` pass.
- Not verified from this environment: the dialog was not driven on screen (no screenshots yet), and no instance was exported from a running launcher.

<!-- 0.9.1 -->
Unknow Launcher 0.9.1 is a fix for short codes: GitHub sign-in now works in the packaged launcher, without setting anything up first.

## Fixed

- **Short codes work out of the box.** Connecting a GitHub account no longer fails with "No GitHub client id is configured". The launcher ships the client id of its device-flow OAuth app, so **Connect GitHub** starts the sign-in and the code can be approved on `github.com/login/device` right after opening the app.
- **Your own OAuth app still wins.** `GITHUB_CLIENT_ID` in the environment or `github-client.json` in the launcher data folder keeps overriding the built-in id, so a fork can use its own app.

## Unchanged

- Only the `gist` scope is requested; the token stays encrypted by the OS, never reaches the renderer and never enters a code. A device-flow client id is public and grants nothing on its own.

## Checks

- `npm run typecheck`, `npm test` (**172 checks**) and `npm run build` pass.
- The built-in client id was used against GitHub's device endpoint: it answers with a device code, a user code and `interval: 5` for `scope=gist`, so the app exists and allows the flow.
- The 0.9.1 installer is built by CI; the sign-in was not completed with a real account from this environment.

<!-- 0.9.0 -->
Unknow Launcher 0.9.0 adds Import and Export for instances: a portable code, a `.zip` bundle or an `.mrpack`, plus **Edit** and **Export** in the right-click menu.

## Added

- **Import from anywhere.** The Import button opens one dialog with two tabs: a file or folder, or a code. It reads an exported `.zip`, an `.mrpack`, a CurseForge pack, a Prism instance or the instance folder itself, and shows a preview first: name, Minecraft version, loader, how many mods are downloaded again, how many travel in the file, and how many config files it carries. Nothing is created before you press **Import**.
- **Portable codes.** A long code is `UNK1-` followed by the compressed JSON of the instance: metadata, the Modrinth and CurseForge ids of every mod, and the small text configs under `config/` (up to 200 KB each). No account, token, local path or world is ever part of it. A code longer than 4,000 characters says so; one over 100,000 is refused.
- **Short codes.** `UNK-` plus 26 Crockford base32 characters point at a private GitHub gist, so a code fits in a chat message. Reading one needs a GitHub account connected with the Device Flow and only the `gist` scope; typing tolerates lower case and `O`/`I`/`L`.
- **Export code, Export file.** The new **Export** menu entry opens a dialog. A long code works offline; a short code needs GitHub. A file is written to Downloads as a `.zip` bundle or an `.mrpack`, with `config/` and `options.txt` by default and, only when you tick the box, the local jars (with the licence warning shown).
- **Edit.** The right-click menu now has **Edit**, which opens the existing instance settings where the icon and banner already live.

## Changed

- **Change icon, Change banner and Export modpack left the menu.** They are inside the Edit settings and the Export dialog now, so the menu no longer has three actions that opened a file picker on click.
- **Import is a review, not a race.** Imports create a new folder (with a ` (2)` suffix when needed) and never write into an existing instance.
- **Progress is honest.** A code import reports "Downloading n/total mods" with the same cancelable card as an install; a mod that cannot be downloaded is counted and named instead of disappearing.

## Security

- **No zip-slip.** Every archive is extracted by a new guarded reader: absolute paths, drive letters, `..`, symlinks, Windows reserved names, more than 20,000 entries and more than 4 GB are refused before a byte is written. This covers downloads from providers too, which used `extractAllTo` before.
- **Mods are downloaded, not trusted.** Every file is fetched over HTTPS from Modrinth or CurseForge and checked by SHA-1 and size; the code only names ids.
- **GitHub token.** Encrypted with Electron `safeStorage` (DPAPI on Windows) in `github-secrets.json`, memory-only when the OS cannot encrypt. It is never logged, never reaches the renderer and never enters a code. `GITHUB_CLIENT_ID` is read from the environment or `github-client.json` in the launcher data folder.

## Fixed

- A `.mrpack` export wrote the instance metadata over `overrides/instance.json` instead of an index file the importer could read.
- Exports overwrote the same file in Downloads every time; they are now timestamped.
- A local `.mrpack` export dropped every local jar silently; it now reports how many files were listed and how many are local.

## Checks

- `npm run typecheck`, `npm test` (**172 checks**, 27 new for the schema, both code shapes, redaction and the archive guard) and `npm run build` pass.
- The archive guard was tested against a real archive patched to carry `../escape.txt`: the import is refused and nothing is written outside the folder.
- Not verified from this environment: the Import and Export dialogs were not driven on screen, and the 0.9.0 installer is built by CI, so it was not run here.
