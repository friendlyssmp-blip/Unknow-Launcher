<!-- 0.7.2 -->
Unknow Launcher 0.7.2 ships one setup that installs, updates and repairs the launcher. The standalone `UnknowLauncher-Updater.exe` is gone: it duplicated the in-app updater and added a fourth file to every release.

## Changed

- **One setup for install and update.** Running `Unknow-Launcher-X.Y.Z-Setup.exe` where the launcher is already installed reads the installed version from the uninstall registry key and asks before touching it:
  - a newer setup offers *Update from vA to vB?* — OK updates in place, Cancel keeps the current version;
  - the same version offers *Repair*, which copies the same build again;
  - an older setup warns that it is a downgrade, with Cancel preselected.
  A machine without the launcher installs with no prompt, a silent `/S` run never shows a dialog, and an install launched by the in-app updater (which already asked) skips the prompt too.
- **User data is never touched.** The setup only writes under its install folder; instances, accounts, backups and settings stay in `%APPDATA%\UnknowLauncher`.
- **Releases carry three files:** `Unknow-Launcher-X.Y.Z-Setup.exe`, `latest.yml` and the `.blockmap`.

## Removed

- **`UnknowLauncher-Updater.exe`.** It was a small .NET Framework window that read the GitHub Releases API, downloaded the newest setup and ran it with `/S`, relaunching the launcher afterwards. Nothing invoked it automatically: it was a manual fallback for a launcher that could not open, and the setup itself now does the same job. Its sources (`tools/updater`), the CI step that built and uploaded it, the `taskkill` guard in `installer.nsh` and the README mentions are gone.

## Installer notes

- **What the `.blockmap` is for.** The file lists the setup in blocks so `electron-updater` can download only the blocks that changed since the installed build instead of the whole installer.
- **What is lost without it.** Updates still work: the updater falls back to downloading the complete setup (~80 MB) every time. The switch is `nsis.differentialPackage` in `electron-builder.yml`; setting it to `false` stops generating the file, and keeping it `true` costs ~87 KB per release.

## Checks

- `npm run typecheck`, `npm test` (131 checks) and `npm run build` pass.
- The NSIS script compiles through electron-builder with no warnings, and the version comparator was run for update, repair, downgrade, `0.7` vs `0.7.0`, `0.9.9` vs `0.10.0` and four-component versions: every result matched.
- Not driven from this environment: clicking the Update, Repair and downgrade dialogs, and a real 0.7.1 → 0.7.2 update. The installer was built here but never executed, so those prompts should be checked on a machine with the launcher installed.
