# Kuteos for iPhone

A [Capacitor](https://capacitorjs.com) app that shows **kuteos.com** itself, with a **Share Extension**: share a link or text from Instagram, Substack, Safari or any app and choose **Kuteos**. The next time you open Kuteos it is saved as a dump, and the sorter files an article in **Read** (a job ad goes to Jobs).

It is installed from this Mac with a free Apple account, not from the App Store.

Because it shows the live site, a new version of kuteos.com reaches the app on its own: there is nothing to reinstall for it. Reinstall only when the 7 days run out (below) or when this folder (`apps/ios`) changes.

## What you need once
1. **Xcode** from the Mac App Store. Open it once and let it install its parts.
2. **Your Apple account in Xcode:** Xcode → Settings → Accounts → **+** → Apple Account. A free account is enough; it shows up as "(Personal Team)".
3. **The iPhone:** connect it to the Mac with a cable, unlock it and tap **Trust**. Then on the iPhone, turn on **Settings → Privacy & Security → Developer Mode** and restart when asked.

## Install, and reinstall every 7 days
With the iPhone connected and unlocked, from the repository root:

```bash
npm run iphone -w @kuteos/ios
```

It copies the offline page (`www/`) into the app, signs it with the first Apple team in Xcode's accounts (kept in `ios/local.xcconfig`, which git ignores), installs it on the first connected iPhone and opens it.

The first time, the iPhone refuses to open the app: **Settings → General → VPN & Device Management**, tap your Apple account under Developer App, then **Trust**.

A free Apple account signs the app for 7 days only. After that it won't open until it is installed again: connect the iPhone and run the same command. Your data stays; it is all in your Kuteos account.

To skip the cable, choose **Window → Devices and Simulators** in Xcode once, select the iPhone and tick **Connect via network**. The iPhone and the Mac then need to be on the same Wi-Fi.

To work in Xcode instead: `npm run build -w @kuteos/ios`, then `npm run open -w @kuteos/ios`, choose the iPhone at the top and press **Run** (▶).

## If Xcode says the identifier is taken
App identifiers are unique across all Apple accounts. Change `KUTEOS_BUNDLE_ID` (now `com.kuteos.app`) in the **App** project's **Build Settings**, under User-Defined. Both targets and the shared App Group follow it.

## How sharing works
- `ShareExtension/ShareViewController.swift` keeps the shared link, text and title in an App Group (`Shared/SharedQueue.swift`) and closes. Nothing is sent from the share menu itself.
- When the app opens or comes back to the front with someone signed in, `App/KuteosSharePlugin.swift` hands the queue to the web app. `apps/web/src/lib/native.ts` saves each share as a `share` dump, which works offline too, and shows a short message with **Open Read**. Only a share that can't be kept even on the phone goes into the dump box instead.
- `App/MainViewController.swift` registers that plugin. `App/SceneDelegate.swift` must start the app with it, not with Capacitor's own `CAPBridgeViewController`.
- If Kuteos isn't in the share menu, scroll the row of apps to the end, tap **More** and turn Kuteos on.

## Online and offline
- `capacitor.config.json` points the app at `https://kuteos.com` (`server.url`). Links to other sites open in Safari.
- After the first visit, the site's service worker keeps a copy on the phone, so Kuteos opens and takes dumps offline; they are sent once the phone is back online. WKWebView runs a service worker only for "app-bound" domains, so `Info.plist` lists `kuteos.com` under `WKAppBoundDomains` and the config sets `limitsNavigationsToAppBoundDomains`.
- If kuteos.com can't be reached and isn't kept yet, the app shows `www/index.html` (`server.errorPath`): "Kuteos can't connect", with **Try again**. It tries again by itself when the phone comes back online.
- Installs from before this change held their own copy of the site, under a different web address. After updating, sign in once more. A dump that was still waiting to be sent in the old copy stays there, so send it before updating.

## Good to know
- **Live text** while you talk comes from the iPhone's own speech recognition (`apps/web/src/lib/appSpeech.ts`, through `@capacitor-community/speech-recognition`), since the app's web view has none. The first time, the iPhone asks to allow Speech Recognition. The audio is recorded as in the browser.
- **Reminders** don't work in the iPhone app: they are web push, and a free Apple account can't send native push. Turn them on in the Home Screen web app instead.
- Confirmation and password-reset emails open in Safari; sign in to the app afterwards.
- A new web version needs a new install: build and press **Run** again.
- `cap sync` (part of the build) rewrites `CapApp-SPM/Package.swift` and `App/App/capacitor.config.json`; edit `capacitor.config.json` in this folder instead.
- The Share Extension target was added to `App.xcodeproj` with the [xcodeproj](https://github.com/CocoaPods/Xcodeproj) gem rather than in Xcode; Xcode can edit it normally from now on.
