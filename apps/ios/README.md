# Kuteos for iPhone

A [Capacitor](https://capacitorjs.com) wrapper around the web app (`apps/web`), with a **Share Extension**: share a link or text from Instagram, Substack, Safari or any app, choose **Kuteos**, and it is in the dump box the next time you open Kuteos, ready to check and send.

It is installed from this Mac with a free Apple account, not from the App Store.

## What you need once
1. **Xcode** from the Mac App Store. Open it once and let it install its parts.
2. **Your Apple account in Xcode:** Xcode → Settings → Accounts → **+** → Apple Account. A free account is enough; it shows up as "(Personal Team)".
3. **The iPhone:** connect it to the Mac with a cable, unlock it and tap **Trust**. Then on the iPhone, turn on **Settings → Privacy & Security → Developer Mode** and restart when asked.

## Build and install
From the repository root:

```bash
npm run build -w @kuteos/ios
npm run open -w @kuteos/ios
```

The first command builds the web app for the iPhone (`KUTEOS_WEB_BASE=/`) and copies it into the Xcode project. The second opens the project in Xcode. There:
1. Select the **App** project in the left column. Under **Signing & Capabilities**, set **Team** to your Personal Team for both targets, **App** and **ShareExtension**.
2. Choose your iPhone at the top of the window and press **Run** (▶).
3. The first time, the iPhone refuses to open the app: **Settings → General → VPN & Device Management**, tap your Apple account, then **Trust**.

## Every 7 days
A free Apple account signs the app for 7 days only. After that it won't open until it is installed again: connect the iPhone and press **Run** in Xcode. Your data stays; it is all in your Kuteos account.

To skip the cable, after the first install choose **Window → Devices and Simulators** in Xcode, select the iPhone and tick **Connect via network**. The iPhone and the Mac then need to be on the same Wi-Fi.

## If Xcode says the identifier is taken
App identifiers are unique across all Apple accounts. Change `KUTEOS_BUNDLE_ID` (now `com.kuteos.app`) in the **App** project's **Build Settings**, under User-Defined. Both targets and the shared App Group follow it.

## How sharing works
- `ShareExtension/ShareViewController.swift` keeps the shared link, text and title in an App Group (`Shared/SharedQueue.swift`) and closes. Nothing is sent from the share menu.
- When the app opens or comes back to the front, `App/KuteosSharePlugin.swift` hands the queue to the web app, where `apps/web/src/lib/native.ts` puts it into the dump box, after any unsent draft.
- If Kuteos isn't in the share menu, scroll the row of apps to the end, tap **More** and turn Kuteos on.

## Good to know
- **Reminders** don't work in the iPhone app: they are web push, and a free Apple account can't send native push. Turn them on in the Home Screen web app instead.
- Confirmation and password-reset emails open in Safari; sign in to the app afterwards.
- A new web version needs a new install: build and press **Run** again.
- `cap sync` (part of the build) rewrites `CapApp-SPM/Package.swift` and `App/App/capacitor.config.json`; edit `capacitor.config.json` in this folder instead.
- The Share Extension target was added to `App.xcodeproj` with the [xcodeproj](https://github.com/CocoaPods/Xcodeproj) gem rather than in Xcode; Xcode can edit it normally from now on.
