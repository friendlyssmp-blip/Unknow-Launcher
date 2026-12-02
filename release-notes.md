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
