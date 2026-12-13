// Kuteos for Mac and Windows: kuteos.com in a window of its own, a tray icon, and a
// shortcut that opens quick capture from anywhere. Closing the window keeps Kuteos running
// in the tray, so the shortcut keeps working; Quit is in the tray menu.
//
// The window shows the website itself, so a new version of kuteos.com reaches the app
// without a new installer, and the site's service worker keeps it working offline.

// No console window next to the app on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    webview::NewWindowResponse,
    AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_opener::OpenerExt;

/// What the window shows.
const SITE: &str = "https://kuteos.com/";

/// Whether a page may open in the Kuteos window. Links to anywhere else (articles, job
/// ads, email links) open in the browser instead, so the window only ever shows Kuteos.
fn stays_in_window(url: &Url) -> bool {
    match url.scheme() {
        "https" => url.host_str() == Some("kuteos.com"),
        // The page's own blank frames and media, and the copy bundled with the app.
        "about" | "blob" | "data" | "tauri" => true,
        "http" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

/// Whether a page the window won't show is handed to the browser (or mail app). Anything
/// else, such as file: or another app's own scheme (search-ms:, ms-settings:), is just stopped,
/// so a page can never make the system open a local file or another program.
fn opens_in_browser(url: &Url) -> bool {
    matches!(url.scheme(), "https" | "http" | "mailto" | "webcal")
}

/// Cmd+Option+K on a Mac.
#[cfg(target_os = "macos")]
const CAPTURE_SHORTCUT: &str = "Command+Alt+K";
/// Windows key+Shift+K elsewhere. Not Ctrl+Alt+K: Windows treats Ctrl+Alt as AltGr, and
/// AltGr+K types a letter on some keyboards (Serbian Latin among them). Windows key+Alt+K
/// is taken too: it mutes the microphone on Windows 11.
#[cfg(not(target_os = "macos"))]
const CAPTURE_SHORTCUT: &str = "Super+Shift+K";

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Shows the window with the cursor in the dump box. The web app listens for this event
/// (apps/web/src/lib/desktop.ts).
fn capture(app: &AppHandle) {
    show(app);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval("window.dispatchEvent(new Event('kuteos:capture'))");
    }
}

fn main() {
    let app = tauri::Builder::default()
        // First, so opening Kuteos again only brings up the one that is already running.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show(app)
        }))
        // Opens links to other sites in the browser.
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        capture(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let browser = app.handle().clone();
            let new_windows = app.handle().clone();
            let site: Url = SITE.parse().expect("SITE is a valid address");
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(site))
                .title("Kuteos")
                .inner_size(1000.0, 760.0)
                .min_inner_size(360.0, 480.0)
                // Tells the web app it is in the desktop app (apps/web/src/lib/desktop.ts).
                .initialization_script("window.__KUTEOS_DESKTOP__ = true;")
                .on_navigation(move |url| {
                    if stays_in_window(url) {
                        return true;
                    }
                    if opens_in_browser(url) {
                        let _ = browser.opener().open_url(url.as_str(), None::<&str>);
                    }
                    false
                })
                // Links that ask for a new window (target=_blank, window.open: news and job links,
                // Connect Spotify, calendar links) go to the browser too. Without this the
                // runtime's default is to drop them, and on Windows nothing would happen at all.
                .on_new_window(move |url, _features| {
                    if opens_in_browser(&url) {
                        let _ = new_windows.opener().open_url(url.as_str(), None::<&str>);
                    }
                    NewWindowResponse::Deny
                })
                .build()?;

            // Another app may have the shortcut already; Kuteos still works without it.
            if let Err(error) = app.global_shortcut().register(CAPTURE_SHORTCUT) {
                eprintln!("Kuteos: couldn't set up the shortcut: {error}");
            }

            let new_dump = MenuItem::with_id(app, "capture", "New dump", true, None::<&str>)?;
            let open = MenuItem::with_id(app, "open", "Open Kuteos", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Kuteos", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&new_dump, &open, &quit])?;
            let mut tray = TrayIconBuilder::new()
                .tooltip("Kuteos")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "capture" => capture(app),
                    "open" => show(app),
                    "quit" => app.exit(0),
                    _ => {}
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while starting Kuteos");

    app.run(|app, event| match event {
        // Clicking the Dock icon brings the window back.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show(app),
        RunEvent::Ready => show(app),
        _ => {}
    });
}
