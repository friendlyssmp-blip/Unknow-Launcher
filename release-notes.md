<!-- 0.9.29 -->
Unknow Launcher 0.9.29 fixes downloads, old and new mod loaders, and Java for each Minecraft version.

## Downloads

- **One download per file path.** Duplicate calls share the same transfer, even across instances. The `.part` file is closed before the rename, a valid destination with the right SHA1 is reused, and a locked file is retried five times with growing waits. If it stays locked, the message names the file and says to close Minecraft or Java.
- **At most 8 parallel downloads** for libraries and assets.

## Fabric on every version

- **Fabric is the only choice.** 1.14+ uses Fabric; 1.3–1.13.2 uses Legacy Fabric under the hood. The build list always comes from the metadata for that Minecraft version, with the newest stable build marked as recommended.
- **Legacy Fabric API.** Old versions install `legacy-fabric-api`, never the modern Fabric API. On 1.13.2 there is no compatible build, so the instance is created without it and the launcher says so. The installed API stays locked as Required.
- **Old profiles launch again.** Profiles that use `minecraftArguments` were started without `--username`, `--gameDir` or `--assetIndex` because an empty argument list shadowed them. Fixed.

## Forge, NeoForge and Quilt

- **Forge 1.6–1.12.2** is installed from `install_profile.json` (`versionInfo` or `version.json`), because old installers reject `--installClient`. Forge 1.13+ runs the installer and its processors. Forge 1.5.2 and older is disabled with “Not available for {version}”.
- **NeoForge 1.20.1** is supported from its real metadata (`net.neoforged:forge`). Versions before 1.20.1 are disabled.
- **Quilt** starts at 1.14. The launcher picks the newest stable Quilt build, which fixes the old beta that broke paths with spaces on Windows.
- **Loader lists** have disk cache, a 15-second limit and a Retry button. Install steps and timings are logged. `--installClient` output shows the real installer step.

## Java and errors

- **Java by version:** 8 up to 1.16.5, 16 for 1.17, 17 for 1.18–1.20.4, 21 from 1.20.5, 25 for 26.x. Natives use the version's own rules and LWJGL 2 in old versions.
- **Clear failures.** A failed loader install deletes the half-created instance and shows the reason with Retry and View log. Other instances and worlds are not touched.

## Tested

- Every combination of 1.8.9, 1.12.2, 1.16.5, 1.20.1 and 26.3 reached the main menu: Vanilla, Fabric (Legacy on old versions), Forge, NeoForge 1.20.1/26.3 and Quilt. 1.13.2 Fabric also works without Legacy Fabric API.
- Checks: main and web typecheck, `npm test` (292 checks) and `npm run build` pass.
- Not checked on screen: the Retry/View log dialogs, the “Not available” cards and a real EPERM lock with a running Java. The installer step has no exact percentage.

<!-- 0.9.28 -->
Unknow Launcher 0.9.28 removes offline accounts, makes Microsoft sign-in the only way in, and improves the interface and updates.

## Microsoft accounts only

- **Offline accounts are gone.** The offline sign-in, its buttons, forms, texts, search entries and translations are removed. Saved offline accounts are deleted on update with a notice; instances, worlds, mods and settings stay.
- **Sign-in is checked before every launch.** The launcher checks Microsoft OAuth, Xbox Live, XSTS, Minecraft entitlements and profile before Play. A Microsoft account already verified on this PC can still play offline; an account that never signed in cannot.
- **No way back to offline.** No argument, edited setting or import can create an offline account.
- **Welcome screen.** With no account, the launcher shows a welcome screen with one button: Sign in with Microsoft.
- **Official downloads and notice.** Minecraft files come only from official servers. About and the welcome screen show: Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.

## Interface

- **Settings.** The page is centered, the category highlight slides, rows fade in one by one, Discord has a “What is shared?” section, search jumps and highlights, and Reset needs a 3-second hold.
- **Buttons.** Shared Button styles with variants, and a quiet Remove button that turns red and shows Remove without moving the row.
- **Hold to delete.** Deleting an instance, world, file, skin, account and Reset needs a 3-second hold. Letting go cancels; Space and Enter work. Fabric API stays protected.
- **Own Vanilla icon.** Vanilla shows its own SVG logo instead of the grass block.
- **Themes.** Every color follows the accent, with no fixed gold. The theme change shows a 400 ms circle from the click, text stays readable, and the choice is saved without a flash.
- **Motion.** New fade and slide, rows in sequence, light on cards and a rim light on the skin. Motion uses only transform and opacity, pauses while the game runs, follows Animations and Reduce motion, and targets 60 FPS.

## Updates

- **One update window.** It checks, shows up to date, shows a new version, downloads with real progress, installs, or shows an error with Retry.
- **Update page.** Shows the version, channel, automatic updates and the release history. The file is checked before install.
- **Clean install flow.** Automatic install restarts by itself only when automatic updates are on; otherwise it waits for “Restart to finish”.

## Notes

- All existing functions remain, except offline accounts.
- The UI was not opened from this environment. Checks: web and main typecheck, `npm test` (289 checks in 59 suites) and `npm run build` pass.
- Manual checks still needed: Microsoft sign-in and offline fallback, welcome screen, theme circle, 3-second holds, Settings table and search, update window and history, frame rate, skin rim light and the deleted-account notice.

<!-- 0.9.27 -->
Unknow Launcher 0.9.27 fixes section screens, skins and project logos, and adds soft 3D cards.

## Fixes

- **Fixed header without sideways scroll.** The header stays still above the content in Settings and Discover.
- **Settings in two columns.** A fixed 200 px category list sits on the left and one column up to 760 px on the right, with compact rows.
- **Appearance order and dependencies.** Theme, Themes you keep, Background, Layout, Motion, Notifications. Moon and star options show only with Night sky.
- **Keep the sidebar pinned works.** The menu shows icons and names when it is on, and icons only when it is off.
- **Create instance ends with Continue.** It opens the new instance page without starting the game.
- **Stop is not a crash.** A game closed with Stop shows as closed, not as code 1.
- **Crash cause and View log.** A real crash notice shows the last error line and a View log button.
- **Project logos.** Skeleton while loading, two retries with a wait, cached icons, a large 28 px initial in the 64 px box and "…" for long names.

## Skins

- **Elytra preview.** Uses the skinview3d elytra model with the equipped cape texture, hides the flat cape and shows the normal elytra when the cape has no elytra texture.
- **Rotate is off by default.** The player stays still until Rotate is on, and can be turned by dragging.
- **New controls and buttons.** Elytra and Rotate switches under the preview, a full-width Choose skin button and Save and Download side by side.
- **Fewer helper texts.** Removed the three small notes above the skin library; checking and conversion still work.

## Motion

- **3D cards.** Instance and project cards tilt up to 7 degrees, scale to 1.02 and show a soft reflection that follows the pointer. The icon rises slightly.
- **Motion rules.** The tilt uses only transform and opacity with requestAnimationFrame, returns in 250 ms and turns off with Animations off or reduced motion.

## Notes

- All existing functions remain.
- The UI was not opened from this environment. Checks: web and main typecheck, `npm test` (289 checks in 59 suites) and `npm run build` pass.
- Manual checks still needed: scroll in Settings and Discover, test the 8 capes with Elytra, turn Rotate and launch the game.

<!-- 0.9.26 -->
Unknow Launcher 0.9.26 fixes layout and controls, adds real progress screens and brings subtle motion back.

## Fixes

- **Home is centered.** The greeting and buttons sit in the middle of the full height, and the footer stays at the bottom.
- **Own dark dropdowns everywhere.** One custom select handles keyboard input and replaces every native select.
- **Minecraft versions sorted newest first.** 1.21, 1.20, 1.16, 1.12, 1.8.
- **Server player counts.** When the maximum is lower than the online count, the card shows only "1212 online".
- **One version source.** The title bar and Home both read the same app version.

## Sizes and motion

- Primary buttons are 52 px high and at least 180 px wide. Normal buttons are 40 px, small buttons 34 px, chips 34 px.
- Page fade with an 8 px rise (220 ms), staggered cards, soft gold hover, button glow and press scale.
- Sliding gold sidebar indicator and sliding tab highlight.
- Modals fade and scale between 0.96 and 1.
- Slow gold glow behind the Home greeting.
- Motion pauses when the window is minimized and while Minecraft runs.
- New **Animations** switch in Settings > Appearance; the system Reduce motion setting is respected.

## Real progress

- Progress bars move with transform only. Unknown totals show an indeterminate bar with no number.
- Downloads show size, total, speed and time left; failures show the reason and Retry.
- **Create instance** turns into a progress screen with the instance name and icon, a large bar, real steps with check marks, Cancel that cleans partial files, and a ready screen with Play and Open instance.
- **Account switch** shows a full-screen transition with three real steps, a minimum of 600 ms, a welcome message and rollback on failure.

## Content and Fabric API

- Minecraft version and modloader filters are fixed in Add content and cannot be removed.
- **Fabric API is required on Fabric instances.** It installs automatically, shows a line lock icon and "Required", has no checkbox, toggle or remove button, and the main process blocks removing or disabling it from single delete, bulk delete, duplicate review and the enabled switch. Updating it still works.
- Installed items show "Installed" in every list, even across CurseForge and Modrinth.
- The content type is one "Mods" dropdown with icons and installed counts: Mods, Resource Packs, Shaders, Data Packs, Worlds and Modpacks in Browse. Choosing one changes the button, search text and Add content target.
- **Add content** is now 90% of the window (up to 1280 px) with fixed header and filters and one scroll area.

## Notes

- All existing functions remain.
- The UI was not opened from this environment. Checks: web and main typecheck, `npm test` (289 checks in 59 suites) and `npm run build` pass.
- Manual checks still needed: Home centering, every dropdown, create and cancel an instance, try to remove Fabric API, switch account and toggle Animations.

<!-- 0.9.25 -->
Unknow Launcher 0.9.25 rebuilds every screen to match the new minimalist design: an icon-only sidebar, a shared header with the account pill, a calm Home, and cards, chips and dialogs with the flat look.

## New layout

- **Icon-only sidebar.** 76 px wide with Home, Instances, Discover, Browse, Servers, Skins, Downloads, Settings and Help. A gold dot marks running downloads.
- **Shared header.** "UNKNOW LAUNCHER" on the left and the account pill on the right. The account menu also holds the extra launcher actions.
- **Home is only the greeting.** It shows Good morning / afternoon / evening, the latest instance with Play and New instance, or a first-instance prompt, plus a footer with Minecraft version, instance count, playtime and launcher version.
- **My Instances, instance page and Create instance.** New headers, search row, loader filters, mod cards, tab chips, counters, two-column create form, five modloader cards and an aligned footer.
- **Discover, Browse and Servers.** Featured pack card, 240 px modpack grid, 300 px mod cards with search and chips, and 440 px server cards with the saved-server prompt.
- **Skins, Downloads and Settings.** Two-column skin preview with capes and saved skins, summary cards in Downloads, and Settings with top search, category chips and a 460 px card grid.
- **Add content dialog.** Wider dialog with search, source chips, version and loader chips that can be removed, and a Done button.

## Notes

- All existing functions remain: menus, shortcuts, instances, mods, skins, capes, servers, downloads, settings, logs, updates, accounts and custom backgrounds.
- Logic, saved data, settings keys and updates are unchanged.

## Checks

- `npm run typecheck` (web and main), `npm test` (289 checks in 59 suites) and `npm run build` pass.
- Not checked on screen from this environment: create an instance, install and remove a mod, launch the game, change skin and cape, and save a setting.

<!-- 0.9.24 -->
Unknow Launcher 0.9.24 brings a new minimalist look to every screen, dialog and menu, with all functions kept.

## New look

- **Flat surfaces everywhere.** The window uses #0D0F13, cards and panels #12151B, borders #242832 and dividers #1C1F26, with a gold accent #F2C14E and the Inter font.
- **All screens redesigned.** Home, My Instances, instance page, Discover, Browse, Servers, Skins, Downloads, Settings and Help now share the same style. Dialogs, menus, toasts, the task panel, the intro and the performance overlay match too.
- **Quiet motion.** Decorative gradients, shadows and blur are gone from the interface. Hover and page animations use only opacity and transform in 120–180 ms, and the reduce motion setting still turns them off.
- **Flat image fallback.** A project or server without a logo shows a #242832 square with its initial.

## Notes

- No function was removed. Custom themes, custom backgrounds, animations and the reduce motion option keep working.
- Logic, saved data, settings keys and updates are unchanged.

## Checks

- `npm run typecheck` (web and main) and `npm test` (289 checks in 59 suites) pass.
- The production build passes.
- Not checked on screen from this environment: create instance, install or remove a mod, launch the game, change skin and cape, and save a setting.

<!-- 0.9.23 -->
Unknow Launcher 0.9.23 makes a new instance ready in seconds, fixes the broken jar hashing worker and makes the Create instance dialog respond at once.

## Fixed

- **Creating an instance no longer takes minutes.** After installing a starter mod, the launcher asked the CurseForge proxy for its fingerprint and waited about a minute for each timeout. The lookup now runs in the background, uses a 5-second limit and is skipped for 5 minutes after the proxy fails, so Fabric, Fabric API, Mod Menu and Sodium install in about a second.
- **Jar hashing runs in its worker again.** The worker loaded the logger, which needs Electron and crashed, so hashing fell back to the main thread and the window stuttered. It now loads only the jar reader.
- **Loader lists switch instantly.** The large Forge and NeoForge maven listings are cached in memory for ten minutes instead of being downloaded on every Minecraft version change.
- **The Create instance dialog answers every keystroke.** The long version list is memoized and no longer rebuilt while typing the name or description, and the loader choice shows an empty state while the new version is checked.

## Checks

- `npm run typecheck`, `npm test` (289 checks) and `npm run build` pass.
- Not checked on screen: the dialog was not opened in a running launcher from this environment.

<!-- 0.9.22 -->
Unknow Launcher 0.9.22 is a small update with no code changes. It checks that the in-app update reaches every launcher.

## Notes

- Nothing changed in the code: only the version number moved from 0.9.21 to 0.9.22, so the update card and the automatic update can be verified.
- Instances, accounts, settings and files are kept as they are.

## Checks

- The release is built and published by the same workflow as 0.9.21.

<!-- 0.9.21 -->
Unknow Launcher 0.9.21 does the same work with a fraction of the CPU: the window no longer redraws itself on every download tick, provider logos are fetched once and served at the size a row draws them, and no CurseForge or Modrinth logo can come out broken.

## Smoothness

- **One update no longer redraws everything.** Thirty components subscribed to the whole store, so every download or task tick re-rendered all mounted screens: 11.7 ms of script per tick on Browse, 18.5 ms on Instances. They now subscribe only to the fields they draw, and the window applies at most one download or task update per frame.
- **Downloads report in groups.** Six transfers used to send about thirty IPC messages a second, each carrying the whole task list; the main process now sends the newest list about eight times a second.
- **Measured on the same machine and the same build:** fifty store updates went from 634 ms of window CPU on Browse to 9 ms (98 % less), from 1008 ms to 10 ms on Instances and from 538 ms to 9 ms on Discover; scrolling Browse went from 1594 ms of work per three seconds with six long tasks (the longest 230 ms) to 218 ms with none.

## Icons

- **One service for every logo.** Provider images are downloaded in the main process, checked to be real images, retried with a growing wait, fetched six at a time, and kept on disk with an ETag so a stale copy is revalidated instead of downloaded again. The window never talks to a CDN, so a blocked host or an expired URL no longer leaves a hole in the grid.
- **Logos arrive at the size the slot draws.** Icons are served at 128 px and banners at 512 px, built from the real dimensions read from the file header, and never enlarged. PNG and JPEG are resized in the main process; WebP, GIF and AVIF go through the browser's own decoder. An animated logo keeps its animation at full size and is only flattened at icon size.
- **A failure is never repeated for every row:** a missing picture answers 404 for ninety seconds and the card draws its initial avatar in a stable colour.
- Tested with 392 mixed projects: 385 with an icon, 385 of 385 loaded, not one broken picture, average decoded width 117 px instead of 256-400.

## Checks

- `npm run typecheck`, `npx eslint` on the touched files, `npm test` (289 checks) and `npm run build` pass; the app was started and every screen walked with the new build.
- Pixel comparison against the previous build: Home 0.06 %, Instances 0.05 % and Discover 0.03 % of pixels changed; Browse and Servers differ only where the search results and the server pings were different between the two runs. No stylesheet, class or inline style was touched, and the blur and star background measured as not being the cost, so they stayed.
- Not verified from this environment: frame rate with a real GPU (this session rasterises in software), a 4 GB machine, a thirty-minute memory soak, and a slow or offline network.

<!-- 0.9.20 -->
Unknow Launcher 0.9.20 tells you why Play failed, refuses a second copy of a mod that is already installed, keeps every server's status its own, paints the background under every screen, makes notices compact, draws real progress with real loading states, and gives Discover modpack cards that look like the packs they show.

## Play, when it fails

- **The failing step is named.** Every failure carries the stage (sign-in, version manifest, libraries, assets, Java, launch), the host it was talking to, the HTTP status and a redacted message, so "Play did nothing" becomes "Downloading libraries · libraries.minecraft.net · 404".
- **The dialog offers Retry and Copy diagnostics**, and Settings → Advanced has the same report plus a connection test (DNS, TCP, TLS, HTTP over IPv4 and IPv6) for the launcher's hosts.
- Fixed the 404 behind the old failures: `lwjgl-platform` and `jinput-platform` builds have no artifact on `libraries.minecraft.net`; they are now merged by coordinate and fetched from Maven.

## Two providers, one library

- **A mod installed once is installed everywhere.** The instance records the project ids from both providers, Browse and Discover mark the project as installed whichever provider lists it, and a second copy is refused before downloading.
- The downloaded jar is read after it lands; when it declares a mod id that is already in the folder, the temporary file is dropped and the existing one kept. The notice names where it came from and offers Replace.

## Servers

- **Every server is pinged on its own**, with SRV lookup, IPv4 fallback and a retry on timeout only. Each card reads Online, Offline or Timed out, and shows how old the answer is ("updated 3 min ago").
- A failed server list no longer leaves skeletons on screen forever: the error is shown with a Retry.

## Looks

- **The background image or GIF reaches every screen.** The app frame is translucent with a light blur, the image is drawn at full opacity and a dim layer keeps text readable.
- **Notices are one compact line**: 40 px tall, 320 px wide at most, three at a time, 2.5 s for info and success, errors stay until dismissed. Tasks moved to the top bar with a badge and a thin progress line.
- **One progress component** labels downloads and installs with the real count, percentage, speed and time left; an unknown total animates a sheen instead of faking a percentage. Loading skeletons and hover motion respect reduced motion.
- Discover modpack cards use the pack's first gallery image (loaded only when the card is visible), with a large logo as fallback, and show loader, Minecraft versions, downloads, update date and provider at uniform heights, with a tooltip on long names.

## Checks

- `npm run typecheck`, `npx eslint` on the touched files, `npm test` (274 tests) and `npm run build` pass.
- Not verified by opening the window in this environment: no visual pass over the new cards, the background translucency or the notices, and the installer was not run on a clean machine.

<!-- 0.9.17 -->
Unknow Launcher 0.9.17 fixes downloads and tasks that stayed at 100 % forever, installs Fabric correctly on old Minecraft versions, and brings the nine-digit code core.

## Fixed

- **Tasks no longer freeze at 100 %.** Downloads, installs and imports share one state machine: queued, running, finalizing, done, failed, cancelled. A task only reads 100 % when it really finished, and the pipelines that stopped at "last file downloaded" now close themselves.
- **A task that stops reporting** is marked as stalled after a minute of silence and shows *Taking longer than usual*, with Cancel, Retry and Clear. Clearing works for finished, failed, cancelled, stalled and interrupted tasks.
- **Tasks left running when the launcher closed** come back as interrupted instead of pretending to still work.
- **Fabric on old versions** now asks both Fabric metadata services and uses the branch that really has builds, so 1.7.10, 1.8.9, 1.10.2, 1.12.2 and 1.13.2 install the right loader and the right API. The UI always says "Fabric"; the branch is internal and stored on the instance.
- **Mods are judged by their jar**, not by the provider's loader tag: a Fabric mod that needs a newer API, a Forge mod or a jar for another loader version is refused with a clear reason instead of breaking the game.

## Coming next

- The nine-digit code (format `123-456-789`, Damm check digit) is implemented and tested, but sharing codes still uses the existing transport until the code service is deployed.

## Checks

- `npm run typecheck`, `npx eslint` on the touched files, `npm test` (240 tests) and `npm run build` pass.
- Not tested by launching Minecraft on each old version yet.

<!-- 0.9.16 -->
Unknow Launcher 0.9.16 finishes removing the old capes mod: it is deleted from every instance folder, not just the ones the launcher lists, and the deletion is retried once the game closes.

## Fixed

- The `unknow-capes.jar` that 0.9.14 shipped is now removed from the app folder **and** from every folder under the instances directory, including instances that were taken out of the list but are still on disk. Its `config/unknow-capes.json` and `config/unknow-capes-cache` go with it.
- Windows keeps that jar open while a game started by 0.9.14 is alive, so 0.9.15 could only try once at start and gave up on `EBUSY`. The launcher now retries when the game exits and every 20 seconds until the file is really gone, and logs every file it removes.

## Notes

- Nothing else inside a `mods` or `config` folder is touched, and the cleanup never stops a running instance.

## Checks

- `npm run typecheck`, `npm test` and `npm run lint` pass.
- Verified on disk: the jar and its config are gone from the installed app and from the instance folder.

<!-- 0.9.15 -->
Unknow Launcher 0.9.15 removes the built-in cape: the Skins page lists only the capes your Microsoft account owns, and the game no longer loads anything extra.

## Removed

- **Unknow Cape** is gone from the cape list, with its two bundled textures and the license note under the panel; the list shows the capes of the signed-in account.
- The **Unknow Capes** client mod no longer ships inside the launcher, and no launch adds `-Dfabric.addMods`: an instance starts with exactly the mods you installed in it.
- The first start of this version deletes the `unknow-capes.jar` that 0.9.14 left next to the app (and in an instance's `mods` folder, should it ever end up there) and touches nothing else.

## Notes

- Settings, instances, skins and library entries carry over untouched: no update migration is needed, because the launcher never stored a cape choice for the removed cape.
- Official Microsoft capes still equip and remove from the same list, and the 3D preview, Classic/Slim and skin uploads are unchanged.

## Checks

- `npm run typecheck` and `npm test` pass; the installer no longer carries the mod jar or the two cape PNGs.
- Not verified on screen: the Skins page after the removal.
<!-- 0.9.14 -->
Unknow Launcher 0.9.14 ships **Unknow Capes**, a client mod that shows the shared capes of other players, and loads it without touching any instance's mods folder.

## Added

- **Unknow Capes** (Fabric and Quilt, Minecraft 26.3) travels inside the launcher and is added to the game with `-Dfabric.addMods`: nothing is copied into the instance, and removing the launcher removes it. Client side only, so a server never sees it.
- The mod reads **one** JSON over HTTPS, caches it on disk and refreshes it every 10 minutes with `ETag`: `{"version":1,"capes":{"unknow":"https://…/unknow.png"},"players":{"<uuid sin guiones o nombre en minúsculas>":"unknow"}}`. Players outside the list keep their normal cape; with an elytra on, the same texture goes on the wings.
- Config at `config/unknow-capes.json` (URL, interval, allowed hosts, `overrideOfficialCape`, `enabled`), overridable with `-Dunknow.capes.url=…`. Default list: `friendlyssmp-blip/Unknow-Launcher-cosmetics`, file `mod/capes.json`.

## Notes

- Only HTTPS, only the hosts in `allowedHosts`, 5 s connect and 10 s read, capped JSON and PNG sizes, and a PNG is only used when it is 64x32 or a multiple. Anything invalid is dropped silently and the game stays vanilla; a version mismatch skips the mixin instead of failing.
- `mod/capes.json` does not exist yet in the cosmetics repo: until it is published, the mod writes one line to the log and changes nothing.

## Checks

- Mod: `./gradlew build` plus 28 unit tests pass, and it was launched in-game on 26.3 with the mod loaded and no mixin errors.
- Launcher: `npm run typecheck` and `npm test` (**228 checks**).
- Not verified: two players seeing each other live, the elytra texture on screen, and frame-time or memory numbers.
<!-- 0.9.13 -->
Unknow Launcher 0.9.13 fixes the cape errors, cuts the instance logo out of any image and adds a second colour for the background.

## Fixed

- **Changing or removing a cape** no longer ends with "Could not load your Minecraft profile". A profile read now waits and retries on a 429/5xx, and when the skin service still refuses, the launcher shows the capes the last read returned instead of an empty panel. A finished change no longer re-reads the profile inside the same minute (that second read was the one being rate-limited).
- The rate-limit message now says what it is: one skin or cape change per minute.

## Added

- **Instance logo editor**: click the instance logo or use *Change logo…* in the instance menu. Choose any PNG, JPG, WebP or GIF, drag the square and use the zoom slider (1x–4x) to pick the part that shows; it saves a 256x256 transparent PNG inside the instance, with *Remove logo* to go back to the box icon.
- **A transparent logo is shown without the box** behind it; an opaque one keeps the panel colour.
- **Background colour** is now its own setting next to the accent (Theme → Background colour), with a picker that writes the hex value at the bottom and builds the surface ramp from the chosen colour.

## Improved

- **Skins** has the Elytra switch right under the player, next to Pause rotation, so the model can be seen with an elytra.

## Checks

- `npm run typecheck` and `npm test` (**228 checks**) pass.
- Not verified on screen: the cape toggle, the logo crop, the elytra switch and the background colour were not driven, and a real skin upload still needs a Microsoft token.
<!-- 0.9.12 -->
Unknow Launcher 0.9.12 adds the Unknow cape and elytra to the Capes section. They ship with the launcher, so every account sees them and they work offline.

## Added

- **Cape from the launcher** lists `Unknow Cape` and `Unknow Elytra` next to the capes of the Microsoft account. Clicking one shows it on the 3D model (as a cape or as an elytra); clicking it again puts the account cape back.
- The two textures (64x32, classic layout) are bundled in the app, and the same files live in `friendlyssmp-blip/Unknow-Launcher-cosmetics` under CC BY 4.0, with a `capes.json` other tools can read.
- The panel says it plainly: Minecraft only renders the cape the Microsoft account owns, so these are launcher art shown in the preview.

## Checks

- `npm run typecheck` passes; the page change does not touch the 228 checks.
- Not verified: the two tiles were not clicked on screen, so the 3D cape and elytra were not looked at.
<!-- 0.9.11 -->
Unknow Launcher 0.9.11 lets you remove a cape by clicking it again, uploads skins through the same HTTP layer as the rest of the launcher, names imported mods from their real project, explains every Environment value, and gives the colour picker HEX, HSL, RGB, opacity and an eyedropper. A GIF background now stops when the window is hidden, the game is running or the performance mode is on.

## Changed

- **Capes toggle.** Clicking the equipped cape removes it (`DELETE /minecraft/profile/capes/active`); clicking any other equips it. The border, the check and the "Remove" label follow the click at once and go back if the request fails.
- **Skin uploads** go through the shared retrying HTTP layer: 20 s timeout, one retry on 5xx/429 with `Retry-After`, a fresh multipart body per attempt and a launcher User-Agent. A skin Minecraft refuses now says so instead of blaming the session, and the avatar cache is dropped after a change.
- **Environment column** shows `Client`, `Server`, `Client + Server` or `Unknown` with a tooltip that names the source: the jar manifest (`fabric.mod.json`, `quilt.mod.json`, the `side` key of `mods.toml`) first, then Modrinth's `client_side`/`server_side`. A bare question mark is gone.
- **Imported mods** get their name, version and author from one pipeline for codes, `.zip` and `.mrpack`: the jar manifest (with `${file.jarVersion}` resolved from `MANIFEST.MF`), the SHA-1/SHA-512 or the CurseForge fingerprint, the project, then the cleaned file name. A mod is never called `1.20.1`, and `CurseForge`, `Instance code` and the Modrinth slug are no longer shown as the author. An `.mrpack` now writes its content index instead of appearing as "Local file".
- **Instance author** comes from the CurseForge manifest, the Modrinth team or the code, and shows "Unknown" when the pack names no one.
- **Background image**: drawn on a canvas, so its frames stop with the window hidden, unfocused, the game running, the animation mode not on "Play" or the new **Performance mode**. The blur is a cheap downscale, and there are sliders for blur and dim.
- **Colours from the image**: a 48x48 read in the main process picks the accent, cached on disk by content hash, and the buttons keep their AA contrast. The colour picker's HEX, HSL and RGB controls share one state, with opacity, the Chromium eyedropper, recent colours, a saved palette and presets.

## Added

- **Themes you keep**: save the current colours and background, apply, delete, export and import them as JSON.
- **Measure background**: real FPS and main-process CPU with the image animating and frozen, then the setting is put back.

## Checks

- `npm run typecheck` and `npm test` (**228 checks**) pass.
- Not verified: a real skin upload needs a Microsoft token, the new modules have no automated test yet, and no screen was driven for the cape toggle, the background or the picker.
<!-- 0.9.10 -->
Unknow Launcher 0.9.10 rebuilds the Mods tab around one table that really replaces the `.jar`, asks before installing the dependencies a new build needs, and closes the old Mod Manager.

## Changed

- **One table for Mods, Resource Packs, Shaders and Data Packs.** Columns for the checkbox, the icon with the file name, the action, the author, the environment, the active toggle and the delete button. The header sorts by name, a search filters the rows, Refresh re-reads the folder, and **Update all** carries its count in a badge: with zero updates the badge is hidden and the button disabled.
- **Update really replaces the file.** The newer build is downloaded to a hidden `.jar.tmp` in `mods/`, checked by size and SHA-1, the old jar is moved to a backup, the temp is renamed in and the backup removed. A locked file says so instead of leaving two jars, and a failure restores the old one. The row changes to **Updating**, then **Retry** or **Up to date**, without reloading the list.
- **Update all** applies three updates at a time with global progress and a summary of the ones that worked and failed. There are no duplicates in `mods/`, the same flow covers resource packs and shaders, and every error is a toast plus a log line.
- **The selection bar** adds **Update selected**, **Disable** and **Delete**. Delete asks first and offers Undo, and the row shows the required dependencies that are missing, with the mods that carry them.
- **Author, environment and enabled state** come from the manifests (`fabric.mod.json`, `quilt.mod.json`, `META-INF/mods.toml`, `mcmod.info`), cached by path, size and time. A pack without a manifest uses its content index.
- **Settings** keeps the release channel for updates and **Clear mod caches**; the rest of the old mod settings are gone.

## Added

- **Dependencies after an update, with confirmation.** Once a new build is applied, the scan names the required mods it declares and that are not installed. A dialog lists each dependency and which updated mod needs it; nothing is installed without pressing **Install N**. Each one is looked up by its mod id on CurseForge and Modrinth, resolved to the newest build for this Minecraft version and loader, downloaded to a hidden temp file, verified by size and SHA-1 and renamed in. Failures are reported per dependency, and a copy already installed is never downloaded again.

## Removed

- The **Mod Manager** button and its `11` badge, and the old update table.
- The plan/apply engine: cleaning and duplicate removal, the incompatibility resolver, the pack update planner, the migration planner, the operation journal with snapshots and trash, undo and history, and the dry-run preview. The settings that only those flows used are gone too.
- The scan no longer checks newer builds per project; updates are checked only by the new service.

## Checks

- `npm run typecheck`, `npm test` (**228 checks**) and `npm run build` pass.
- Not verified: the table was not driven on screen from this environment, so there are no screenshots and the confirmation dialog was not clicked.

<!-- 0.9.9 -->
Unknow Launcher 0.9.9 makes the instance logo readable at a glance — the same box is 64 to 84 px instead of 48 — and leaves Discord Rich Presence with one switch, because the other three only made the same profile longer.

## Changed

- **The instance logo is more than twice the area.** A card in the grid shows it at 64–84 px (48 px before), the instance header at 76–96 px, a list row at 56 px and `Ctrl+K` at 24 px. It is still the original image drawn with `object-fit: contain`: nothing is stretched, nothing is cropped, and the name, the loader, the version and the Play button keep their place.
- **Pixel art stays sharp.** An icon of 128 px or less is drawn with `image-rendering: pixelated` instead of the smooth filter, which is what turned a 64 px Minecraft icon into a blurry smear.
- **One size, defined once.** The four sizes are tokens in `index.css` (`--instance-logo`, `-lg`, `-sm`, `-xs`) read by a single `InstanceLogo` component, so My Instances, the list view, Home, the instance header and the command palette can no longer disagree.
- **No logo, same box.** An instance without a logo shows the default Boxes icon in the same square, so the cards of a row stay aligned.
- **Discord is one switch.** Settings → General keeps *Enable Discord Rich Presence*; *Show instance name*, *Show time played*, *Show launcher activity* and the *Test presence* button are gone, and the profile always carries what those switches used to turn on.

## Fixed

- **The logo no longer uses `object-cover`.** A wide icon was cropped in the card and in the instance header; both now contain it.
- **A missing icon leaves no gap.** The default icon fills the same box at the same size instead of shrinking the slot.

## Checks

- `npm run typecheck`, `npm test` (**222 checks**) and `npm run build` pass.
- Not verified: the new sizes were not looked at on screen, and Windows display scaling at 125% and 150% was not exercised. The sizes are CSS pixels, so they follow the scale factor like the rest of the window; the 64 px minimum holds when the window is narrow.

<!-- 0.9.8 -->
Unknow Launcher 0.9.8 gives a share code room to be typed — nine boxes, paste anywhere — and puts the launcher in Discord, with the section you are on, the game you are playing and the installs in progress.

## Changed

- **Import by code is nine boxes.** One box per character: typing moves to the next one, Backspace steps back, the arrows, Home and End move around, and the code is checked as soon as the ninth character lands. The boxes turn green with the pack they found and red with the reason when the code is wrong.
- **Paste works anywhere.** Ctrl+V in any box, or the **Paste** button, spreads the whole code across the boxes; a long `UNK1-` code opens the long-code field on its own instead of being cut to nine characters.
- **Six-character codes still import.** A code from 0.9.5 or 0.9.6 fills the first six boxes and says to press **Check code**, because nine characters are read automatically and six are not.

## Added

- **Discord Rich Presence.** The launcher shows what you are doing in your Discord profile: *Browsing the launcher* with the section, *Launching Minecraft…*, *Installing mods* with a real *12 of 74*, and *Playing <instance>* with *Minecraft 1.21.4 · Fabric* and a timer. It works out of the box: the application ID ships in the build and `DISCORD_CLIENT_ID` or `discord-client.json` can replace it. Legacy Fabric reads as Fabric.
- **It waits for Discord.** Closed Discord is not an error and never a dialog: the launcher keeps working and reconnects on its own, retrying after 30 seconds, 60, two minutes and then every five minutes. One update is sent every 15 seconds at most, always the newest state.
- **Four switches and a test.** Settings → General → Discord Rich Presence holds Enable, Show instance name, Show time played and Show launcher activity, all findable in `Ctrl+K`, plus **Test presence**, which says *Connected as …* or *Discord isn’t running*.

## Privacy

- The profile carries the section, the instance name, the Minecraft version and the loader. Never a path, an account, a Microsoft username, a server address or the list of mods. Turning the switch off clears the presence immediately, and the client and its timers are released.
- There is no server presence, because the launcher cannot know which server you joined. The setting is left out rather than shipped doing nothing.

## Checks

- `npm run typecheck`, `npm test` (**222 checks**, 14 new for the presence) and `npm run build` pass.
- The shipped application ID was used against a running Discord client: it answered `ready`, published the idle activity, and the log shows one send per state change and none inside the 15-second window.
- Not verified: the imported-code boxes were not looked at on screen, a second account was not used to read the profile, and the playing/timer state was not exercised. The art assets (`app_logo`, `fabric`, `forge`, `neoforge`, `quilt`, `vanilla`) have to exist in the Discord application; a missing key falls back to the app logo.

<!-- 0.9.7 -->
Unknow Launcher 0.9.7 makes a share code nine characters long: six that name the pack and three that check it, so a mistyped code is refused instead of opening a different pack.

## Changed

- **Nine characters, not six.** **Export with code** now returns a code such as `K7QM4X2P9`, with no `UNK-` prefix and nothing to type around it. The first six characters are the id of the uploaded document, as before; the last three travel inside the document itself.
- **The last three characters are checked.** On import the launcher compares the three characters you typed with the three stored in the pack. A wrong last trio says *That code does not match this pack. Check the last three characters.* instead of silently loading another pack; a code whose id does not exist says *No pack was found for this code. Check all nine characters.*
- **Old codes still work.** A six-character code from 0.9.5 or 0.9.6 imports unchanged, and a 26-character code from 0.9.0–0.9.4 still asks for the GitHub account that created it. Long `UNK1-` codes are untouched.
- **A failed upload is retried.** The share host sometimes answers an upload with an empty body; the exporter now tries three times, 2.5 seconds apart, before falling back to the long code.

## Updating

Run the 0.9.7 installer over the existing install, or use the update card in Settings once 0.9.6 is running. Instances, accounts, settings and already-imported packs are kept.

## Checks

- `npm run typecheck`, `npm test` (**208 checks**, 36 for the nine-character code) and `npm run build` pass.
- The whole path was exercised against a local host that answers like the real one: nine codes generated, uploaded and read back, all refused when a character of the id or of the last three was wrong.
- Not verified: the two dialogs were not driven on screen, and the share host was returning empty documents while this build was made, so a live code was not created from the running launcher.

<!-- 0.9.6 -->
Unknow Launcher 0.9.6 puts the buttons back. Since 0.9.4, every button built on the shared Button component had lost its click handler, so Update, Download, Import, Accept and the rest did nothing while the window still looked fine.

## Fixed

- **Buttons click again.** The 0.9.4 redesign removed the ripple effect and, with it, the line that attached the handler to the `<button>`: `onClick` was still being taken out of the props, so it never reached the element. It is attached again, which repairs the update prompt, the update card in Settings, the update row in Home and every other Button in the launcher.
- **A test keeps it that way.** `scripts/ui-button-test.mjs` reads the renderer sources and fails when a component takes `onClick` out of its props without putting it back.

## Updating from 0.9.4 or 0.9.5

Those builds cannot start an update from inside the launcher, because the button that does it is one of the dead ones. Download the 0.9.6 installer from the release page once and run it over the existing install; it upgrades in place and keeps instances, accounts and settings. From 0.9.6 on, the in-app update works again.

## Checks

- `npm run typecheck`, `npm test` (**204 checks**, 3 new for the handler) and `npm run build` pass.
- Not verified: the repaired buttons were not clicked in a running launcher from here.

<!-- 0.9.5 -->
Unknow Launcher 0.9.5 makes instance codes work without a GitHub account, fixes the logos that never loaded and puts the buttons that did nothing to work.

## Changed

- **Codes need no sign-in.** **Export with code** now uploads the pack document anonymously and hands back a six-character code (`UNK-XXXXXX`) with no account, token or GitHub connection on either side. The import reads it with one request; the GitHub connect card is gone from both dialogs.
- **The long code is still the fallback.** When the share host is unreachable, the exporter writes the offline code instead of failing, and the result card says which one you got.
- **Old codes are still readable.** Codes made by 0.9.0–0.9.4 point at a private gist and still import, but they ask for the GitHub account that created them; the dialog now says so instead of offering a sign-in card.
- **Browse takes the search term.** A palette entry or a Discover card opens Browse with its query already in the field, and a vanilla instance only offers resource packs, data packs and worlds.
- **The short-code result is honest.** It lists items and configs, says the code needs no account, and states that anyone holding it can read the pack list.

## Fixed

- **Modpack logos load.** A cached logo could finish before the image was wired up and stay invisible at opacity 0, which looked like a logo that never loads; it is now checked on mount, and a source that 404s draws the fallback instead of a broken glyph.
- **A logo survives a cleared cache.** An imported modpack keeps a local copy of its icon inside the instance folder, so clearing the image cache no longer leaves it blank.
- **Discover filters reach the provider.** The preload forwarded neither the Minecraft version nor the loader, so every featured row ignored the two selects at the top.
- **Sort works.** The Sort button next to a content list toggled nothing; it now switches between name and recently added and shows which one is active, staying in step with the order select.
- **Debug logging is applied.** Settings → Advanced → Debug logging saved the flag but never changed the log level; it now applies on launch and as soon as the setting changes.

## Removed

- **The Discord button.** It only answered "There is no Discord yet" and opened nothing, so the sidebar keeps GitHub and Help only.

## Checks

- `npm run typecheck`, `npm test` (**201 checks**) and `npm run build` pass.
- Not verified: the working screens were not driven in the running app, so there are no screenshots of these changes.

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
