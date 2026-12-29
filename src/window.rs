//! Eigenes ProjectHub-Fenster: WebView2 unter Windows, WebKitGTK unter Linux.

use crate::server::{folder_dialog, App, UiCommand};
use crate::store::{read_json, write_atomic};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tao::dpi::{LogicalPosition, LogicalSize};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::window::{Icon, Theme, Window, WindowBuilder};
use wry::{NewWindowResponse, WebContext, WebViewBuilder};

enum UserEvent {
    Quit,
    Focus,
    Dark(bool),
    Title(String),
    PickFolder(Option<PathBuf>, Sender<Option<PathBuf>>),
}

/// Ist die Anzeige-Komponente des Systems vorhanden?
pub fn available() -> bool {
    #[cfg(target_os = "linux")]
    if std::env::var_os("DISPLAY").is_none() && std::env::var_os("WAYLAND_DISPLAY").is_none() {
        return false;
    }
    wry::webview_version().is_ok()
}

fn icon() -> Option<Icon> {
    // Fertige RGBA-Pixel wären groß – das PNG aus der App wird beim Bauen eingebettet und hier gelesen
    let mut reader = png::Decoder::new(std::io::Cursor::new(include_bytes!(
        "../app/icons/icon-192.png"
    )))
    .read_info()
    .ok()?;
    let mut buf = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buf).ok()?;
    buf.truncate(info.buffer_size());
    if info.color_type == png::ColorType::Rgb {
        buf = buf
            .as_chunks::<3>()
            .0
            .iter()
            .flat_map(|p| [p[0], p[1], p[2], 255])
            .collect();
    }
    Icon::from_rgba(buf, info.width, info.height).ok()
}

fn save_bounds(window: &Window, file: &Path, normal: &(LogicalPosition<f64>, LogicalSize<f64>)) {
    let (pos, size) = normal;
    let state = json!({
        "x": pos.x.round(), "y": pos.y.round(), "width": size.width.round(), "height": size.height.round(),
        "maximized": window.is_maximized(),
    });
    let _ = write_atomic(file, state.to_string().as_bytes());
}

/// Öffnet das Fenster und kehrt nicht zurück; mit dem Fenster endet das Programm.
pub fn run(app: Arc<App>, url: String) -> Result<(), Box<dyn std::error::Error>> {
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let state_file = app.store.dir.join("fenster.json");

    // Größe und Position vom letzten Mal
    let saved = read_json(&state_file);
    let get = |key: &str, default: f64| {
        saved
            .as_ref()
            .and_then(|s| s[key].as_f64())
            .unwrap_or(default)
    };
    let size = LogicalSize::new(
        get("width", 1360.0).max(640.0),
        get("height", 860.0).max(420.0),
    );
    let pos = LogicalPosition::new(get("x", 80.0), get("y", 60.0));
    // … nur, wenn die Titelleiste auf einem vorhandenen Bildschirm liegt
    let visible = event_loop.available_monitors().any(|m| {
        let origin = m.position().to_logical::<f64>(m.scale_factor());
        let area = m.size().to_logical::<f64>(m.scale_factor());
        pos.x + size.width > origin.x + 100.0
            && pos.x < origin.x + area.width - 100.0
            && pos.y >= origin.y - 20.0
            && pos.y < origin.y + area.height - 60.0
    });
    let mut builder = WindowBuilder::new()
        .with_title("ProjectHub")
        .with_inner_size(size)
        .with_min_inner_size(LogicalSize::new(640.0, 420.0))
        .with_maximized(saved.as_ref().is_some_and(|s| s["maximized"] == true))
        .with_window_icon(icon());
    if visible {
        builder = builder.with_position(pos);
    }
    let window = builder.build(&event_loop)?;
    let background = if window.theme() == Theme::Dark {
        (0x14, 0x18, 0x1f, 255)
    } else {
        (0xf3, 0xf4, 0xf7, 255)
    };

    let proxy = Mutex::new(event_loop.create_proxy());
    let _ = app.ui.set(Box::new(move |cmd| {
        let event = match cmd {
            UiCommand::Focus => UserEvent::Focus,
            UiCommand::PickFolder(dir, tx) => UserEvent::PickFolder(dir, tx),
        };
        proxy
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .send_event(event)
            .is_ok()
    }));

    // Gleicher Speicherort wie beim früheren Fenster: gemerktes Sicherungs-Passwort und
    // Gerätename bleiben erhalten
    let mut context = WebContext::new(Some(app.store.dir.join(if cfg!(windows) {
        "WebView2"
    } else {
        "webview"
    })));
    let (ipc, title) = (event_loop.create_proxy(), event_loop.create_proxy());
    let own = url.clone();
    let builder = WebViewBuilder::new_with_web_context(&mut context)
        .with_url(&url)
        .with_background_color(background)
        .with_ipc_handler(move |msg| {
            // ProjectHub meldet sein Farbschema (theme.js) – die Titelleiste zieht mit
            if let Some(theme) = msg.body().strip_prefix("theme:") {
                let _ = ipc.send_event(UserEvent::Dark(theme == "dark"));
            }
        })
        .with_document_title_changed_handler(move |t| {
            let _ = title.send_event(UserEvent::Title(t));
        })
        // Links auf andere Seiten im Standard-Browser öffnen, nicht im ProjectHub-Fenster
        .with_new_window_req_handler(|url, _| {
            open_external(&url);
            NewWindowResponse::Deny
        })
        .with_navigation_handler(move |target| {
            let internal = target.starts_with(&own) || !target.starts_with("http");
            if !internal {
                open_external(&target);
            }
            internal
        });
    #[cfg(target_os = "linux")]
    let webview = {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        builder.build_gtk(window.default_vbox().ok_or("Fenster ohne Inhaltsbereich")?)?
    };
    #[cfg(not(target_os = "linux"))]
    let webview = builder.build(&window)?;

    let mut webview = Some(webview);
    let quit = event_loop.create_proxy();
    let mut normal = (pos, size);
    event_loop.run(move |event, _, control| {
        let _keep = &context;
        *control = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                save_bounds(&window, &state_file, &normal);
                window.set_visible(false);
                // Die Seite schickt dabei Ungespeichertes noch los (app.js)
                if let Some(view) = &webview {
                    let _ = view.evaluate_script("window.dispatchEvent(new Event('pagehide'))");
                }
                exit_when_idle(app.clone(), quit.clone());
            }
            Event::WindowEvent {
                event: WindowEvent::Moved(_) | WindowEvent::Resized(_),
                ..
            } if !window.is_maximized() && !window.is_minimized() => {
                let scale = window.scale_factor();
                if let Ok(p) = window.outer_position() {
                    normal = (p.to_logical(scale), window.inner_size().to_logical(scale));
                }
            }
            Event::UserEvent(UserEvent::Quit) => drop(webview.take()),
            Event::UserEvent(UserEvent::Focus) => {
                window.set_minimized(false);
                window.set_visible(true);
                window.set_focus();
            }
            Event::UserEvent(UserEvent::Dark(dark)) => {
                window.set_theme(Some(if dark { Theme::Dark } else { Theme::Light }));
            }
            Event::UserEvent(UserEvent::Title(t)) => window.set_title(&t),
            Event::UserEvent(UserEvent::PickFolder(dir, tx)) => {
                // Windows braucht das Fenster als Besitzer, sonst öffnet sich der Dialog dahinter
                #[cfg(windows)]
                let _ = tx.send(folder_dialog(dir).set_parent(&window).pick_folder());
                #[cfg(not(windows))]
                std::thread::spawn(move || tx.send(folder_dialog(dir).pick_folder()));
            }
            _ => {}
        }
    });
}

/// Wartet nach dem Schließen auf die letzten Anfragen der Seite und beendet dann das Programm.
/// In einem eigenen Thread, weil die Ereignisschleife unter Linux ohne Fenster nicht mehr aufwacht.
fn exit_when_idle(app: Arc<App>, quit: EventLoopProxy<UserEvent>) {
    std::thread::spawn(move || {
        let since = Instant::now();
        std::thread::sleep(Duration::from_millis(800));
        while app.active.load(Ordering::SeqCst) > 0 && since.elapsed() < Duration::from_secs(5) {
            std::thread::sleep(Duration::from_millis(100));
        }
        // Anzeige ordentlich beenden, damit sie ihren Speicher fertig schreibt
        let _ = quit.send_event(UserEvent::Quit);
        std::thread::sleep(Duration::from_millis(400));
        std::process::exit(0);
    });
}

fn open_external(url: &str) {
    if url.starts_with("https://") || url.starts_with("http://") {
        let _ = open::that_detached(url);
    }
}
