# Kuteos for Mac and Windows

A [Tauri](https://tauri.app) window that shows **kuteos.com** itself, with:
- a tray icon (New dump, Open, Quit); closing the window keeps Kuteos running there
- a shortcut that opens quick capture from any app: **Windows key+Shift+K** on Windows, **Cmd+Option+K** on a Mac

Because it shows the live site, a new version of kuteos.com reaches the app on its own. A new installer is needed only when this folder (`apps/desktop`) changes.

## Online and offline
- `src-tauri/src/main.rs` opens the window on `https://kuteos.com/`. Links to any other site open in the browser, so the window only ever shows Kuteos. Only web, email and calendar-subscription (`webcal:`, from Dini Günler) links are handed on: a `file:` link or another program's link scheme is simply stopped.
- What kuteos.com may ask of the app is in `src-tauri/capabilities/site.json`: opening links in the browser, nothing else. The tray, the shortcut and quick capture are driven from the Rust side and need no permission.
- After the first visit, the site's service worker keeps a copy, so the app opens and takes dumps offline. The very first start needs a connection.
- Installs from before this change held their own copy of the site, under a different web address. After updating, sign in once more. A dump that was still waiting to be sent in the old copy stays there, so send it before updating.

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
