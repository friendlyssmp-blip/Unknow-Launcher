<!-- 0.6.1 -->
Unknow Launcher 0.6.1 rebuilds the startup intro from the real brand letters and closes three small gaps: the launcher can now be told to exit instead of staying in the tray, the diagnostic overlay can be moved out of the way, and the closing behaviour is finally searchable.

## Added

- **Letter-by-letter intro.** The title is no longer one flat image: each of the 14 positions drops in on its own, then settles with a small rebound, a spark on the last letter and a light sweep across the whole wordmark. The letters are the original brand PNGs, reused by position (U, N, K, N, O, W and L, A, U, N, C, H, E, R share 11 files), so there are no duplicate assets.
- **The intro reports real startup steps.** The bar tracks loaded instances and accounts instead of looping, and the caption reads *Loading instances*, *Checking accounts*, *Preparing the launcher* or *Opening your library*.
- **The performance overlay can be dragged.** Grab the handle and drop the panel wherever you want; it stays inside the window, survives a resize and remembers its place between sessions.
- **Clear answer for closing the launcher.** Settings → General → *When the launcher closes* offers **Stay in background** (downloads keep running) or **Close completely**, and the search index finds it in English and Spanish.

## Changed

- **Intro timing is bounded.** Letters enter every 85 ms (45 ms with *Short intro*), the finished title is held briefly, and the whole sequence leaves between 1.8 and 2.3 seconds — never later than 3.5 seconds, even if an asset or the app stalls. The exit slides towards the sidebar instead of cutting.
- **The letters are clean on any background.** The brand PNGs carry an opaque maroon plate; it is keyed out by luminance at load time and cropped to the ink, so the wordmark sits on the starfield without a box. The files on disk are untouched.
- **Reduce animations is respected everywhere.** With it on, the title is shown finished and the intro leaves in about 0.3 seconds.
- **Long titles stay readable.** Below a scale of 0.62 the wordmark folds into two lines with proportional spacing and kerning for *LA*, *AU* and *UN*.

## Fixed

- **A closed window no longer hides a running download by accident.** Choosing *Close completely* is now an explicit option with the trade-off spelled out, instead of an unexplained toggle.
- **The diagnostic overlay could cover the sidebar footer.** It is now moveable and clamped to the viewport, including after a window resize.

## Performance

- The intro animates only `transform` and `opacity`, never layout, and keeps no `setState` inside the animation loop. Letter images are decoded once, keyed to object URLs and cached; timers and URLs are released when the component unmounts.
- Measured on the 0.6.0 install: 4 processes, about 552 MB RAM and 17 % of four cores over 20 seconds idle, with the longest frame at 3.9 s during the first scan of 68 mods. Frame rate and time-to-first-window are still unmeasured from a desktop session.

## Tests

- `npm test` runs 103 checks, including the new letter-layout suite (kerning, word gap, stacking and proportional scale). `npm run typecheck`, `npm run lint` and `npm run build` pass.
- The intro itself was not watched running from this environment; the layout was verified against generated crops of the real letters.
