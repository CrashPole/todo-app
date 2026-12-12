# Kuteos for Mac and Windows

A [Tauri](https://tauri.app) wrapper around the web app (`apps/web`), with:
- a tray icon (New dump, Open, Quit); closing the window keeps Kuteos running there
- a shortcut that opens quick capture from any app: **Windows key+Shift+K** on Windows, **Cmd+Option+K** on a Mac

The app holds its own copy of the web app, so a new web version needs a new installer.

## Build the installers
On GitHub, **Actions → Desktop installers → Run workflow** builds a Windows installer and a Mac disk image (Intel and Apple silicon). Both can be downloaded from the run's page for 14 days.

GitHub only offers that button once `.github/workflows/desktop.yml` is on the repository's default branch, so the workflow also runs on every push to `kuteos-2` (or `desktop-ci`) that changes the desktop app, the web app, `packages/` or `package-lock.json`.

The installers aren't signed with a paid certificate:
- **Windows** shows "Windows protected your PC" the first time: More info → Run anyway.
- **Mac** refuses to open it the first time: System Settings → Privacy & Security → Open Anyway.

## Build on your own computer
Needs [Rust](https://rustup.rs). From this folder, in a POSIX shell:

```bash
KUTEOS_WEB_BASE=/ npm run build --prefix ../..
npx @tauri-apps/cli@2 build
```

There is no `package.json` here, so none of this is installed with the rest of the repository. The first build writes `src-tauri/Cargo.lock`, which should be committed.

The icons in `src-tauri/icons/` are the black and white logo (`apps/web/public/logo.svg`) on a rounded tile with the Mac icon margin, made with `npx @tauri-apps/cli@2 icon <that svg>`; only the five files `tauri.conf.json` lists are kept.

## Good to know
- Live text while you speak may be missing in the desktop app. The recording is still kept.
- On a Mac, the first recording asks for the microphone and the first webcam photo asks for the camera. The app declares both in `src-tauri/Entitlements.plist`; without that, the hardened runtime Tauri signs with blocks them.
- The Windows shortcut isn't Ctrl+Alt+K: Windows reads Ctrl+Alt as AltGr, and AltGr+K types a letter on some keyboards.
- Confirmation and password-reset emails open in the browser; sign in to the desktop app afterwards.
- Reminders (W1) are web push, which the desktop app's window doesn't receive, so Settings there says to turn them on in a browser or on the phone. Native reminders while the app runs would use [tauri-plugin-notification](https://v2.tauri.app/plugin/notification/): add the crate and its `notification:default` permission in `capabilities/default.json`, then have the web app (when `isDesktop`) check every minute whether the morning or evening time has passed with practices open, using `routinePartAt` and `routineProgress` from `packages/core`. Left for a build with Rust at hand, since adding the crate changes `Cargo.lock`.
