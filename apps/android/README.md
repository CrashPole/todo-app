# Kuteos for Android

A [Capacitor](https://capacitorjs.com) app that shows **kuteos.com** itself, with **Share to Kuteos** and **native speech recognition**: share a link or text from Instagram, Substack, Chrome or any app and choose **Kuteos**. The next time you open Kuteos it is saved as a dump, and the sorter files an article in **Read** (a job ad goes to Jobs).

Unlike the iPhone app, an Android APK does not expire after 7 days, needs no paid developer account, and can be built in GitHub Actions without installing Android Studio locally.

Because it shows the live site, a new version of kuteos.com reaches the app on its own: there is nothing to reinstall for it. Reinstall only when this folder (`apps/android`) changes.

## Option 1: Install the APK built by GitHub (no setup on your computer)
1. Enable the workflow once (from a GitHub sign-in with the `workflow` scope: `git mv apps/android/android.workflow.yml .github/workflows/android.yml`, commit and push, or push the local `gemini-n3-workflow` branch after `gh auth refresh -h github.com -s workflow`).
2. On GitHub, open **Actions → Android app** (runs automatically when `apps/android` changes, or press **Run workflow**).
3. Download the **kuteos-android** artifact on your Android phone (or unzip `Kuteos.apk` on your computer and send it to the phone) and tap `Kuteos.apk` to install.
4. The first time, Android asks to **Install unknown apps** for your browser or Files app: allow it, then tap **Install** (and **Install anyway** if Play Protect asks about an unverified personal app).

## Option 2: Build and install from your computer
1. **Android Studio** (includes Java 21, the Android SDK and `adb`). Open it once to finish setup.
2. **On the Android phone:** open **Settings → About phone**, tap **Build number** 7 times, then in **Settings → System → Developer options** turn on **USB debugging** (or **Wireless debugging**).
3. Connect the phone, unlock it and tap **Allow USB debugging**, then from the repository root run:

```bash
npm run android -w @kuteos/android
```

To work in Android Studio instead: `npm run build -w @kuteos/android`, then `npm run open -w @kuteos/android`, choose the phone at the top and press **Run** (▶).

## How sharing works
- `ShareActivity.java` appears as **Kuteos** in Android's system share sheet (`ACTION_SEND` for links and text), keeps the shared title, text and link in `SharedQueue.java` (`SharedPreferences`, capped at 20), shows a confirmation card and closes right back to the app you were reading. Nothing is sent over the network from the share sheet itself.
- When Kuteos opens or comes back to the front with someone signed in, `KuteosSharePlugin.java` hands the queue to the web app (`KuteosShare.take()`). `apps/web/src/lib/native.ts` saves each share as a `share` dump (offline too) and shows a short message with **Open Read**.

## Online and offline
- `capacitor.config.json` points the app at `https://kuteos.com` (`server.url`). Links to other sites open in your default browser or matching app (such as Spotify or Google Calendar).
- After the first visit, the site's service worker keeps a copy on the phone, so Kuteos opens and takes dumps offline; they upload once the phone is back online.
- If kuteos.com can't be reached and isn't kept yet, the app shows `www/index.html` (`server.errorPath`): "Kuteos can't connect", with **Try again**, and reconnects automatically when back online.

## Good to know
- **Live text** while you talk uses Android's own speech recognition (`KuteosSpeechPlugin.java`, bridged to `apps/web/src/lib/appSpeech.ts` under the `SpeechRecognition` plugin interface), handling pauses and multiple takes in the same dump while `MediaRecorder` records the audio.
- **Handwritten paper notes** (`PH1`–`PH3`), **Weather ("Use my location")** and **Vakitler / Kıble ("Konumumu kullan")** prompt for camera or location permission on first use.
- **Back gesture / button:** closes an open sheet or dialog first, then steps back through views, and minimizes Kuteos from the top screen.
- **Reminders** are web push and don't run inside the Capacitor WebView; turn them on in Chrome (or the Home Screen web app installed from Chrome on kuteos.com) if you want morning and evening push notifications on Android.
- `cap sync` (part of `npm run build -w @kuteos/android`) rewrites `android/capacitor.settings.gradle`, `android/app/capacitor.build.gradle` and `android/app/src/main/assets/capacitor.config.json`; edit `capacitor.config.json` in this folder instead.
