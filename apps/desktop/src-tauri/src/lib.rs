mod audio;
mod auth;

use std::sync::Mutex;

use audio::{Capture, CaptureStatus};
use auth::Session;
use tauri::State;

#[derive(Default)]
struct App {
    // Held in memory only: quitting the app signs out.
    session: Mutex<Option<Session>>,
    capture: Mutex<Option<Capture>>,
}

#[tauri::command]
async fn login(
    app: State<'_, App>,
    server: String,
    email: String,
    password: String,
) -> Result<Session, String> {
    let session = auth::login(&server, &email, &password).await?;
    *app.session.lock().unwrap() = Some(session.clone());
    Ok(session)
}

#[tauri::command]
async fn session(app: State<'_, App>) -> Result<Option<Session>, String> {
    let current = app.session.lock().unwrap().clone();
    let Some(current) = current else {
        return Ok(None);
    };
    if auth::check(&current).await? {
        return Ok(Some(current));
    }
    sign_out(&app);
    Ok(None)
}

#[tauri::command]
fn logout(app: State<'_, App>) {
    sign_out(&app);
}

fn sign_out(app: &App) {
    *app.session.lock().unwrap() = None;
    *app.capture.lock().unwrap() = None;
}

fn status(capture: &Option<Capture>) -> CaptureStatus {
    capture
        .as_ref()
        .map(Capture::status)
        .unwrap_or_else(|| CaptureStatus::idle(audio::mock_enabled()))
}

// Async so that opening devices and permission prompts stay off the UI thread.
#[tauri::command]
async fn start_capture(app: State<'_, App>) -> Result<CaptureStatus, String> {
    if app.session.lock().unwrap().is_none() {
        return Err("Sign in to start listening.".into());
    }
    let mut capture = app.capture.lock().unwrap();
    if capture.is_none() {
        let started = Capture::start(audio::mock_enabled());
        if !started.status().running {
            return Ok(started.status());
        }
        *capture = Some(started);
    }
    Ok(status(&capture))
}

#[tauri::command]
fn stop_capture(app: State<'_, App>) -> CaptureStatus {
    let mut capture = app.capture.lock().unwrap();
    *capture = None;
    status(&capture)
}

#[tauri::command]
fn capture_status(app: State<'_, App>) -> CaptureStatus {
    status(&app.capture.lock().unwrap())
}

pub fn run() {
    tauri::Builder::default()
        .manage(App::default())
        .invoke_handler(tauri::generate_handler![
            login,
            session,
            logout,
            start_capture,
            stop_capture,
            capture_status
        ])
        .run(tauri::generate_context!())
        .expect("Rigour Live could not start");
}

#[cfg(test)]
mod tests {
    #[test]
    fn overlay_window_is_protected_and_floating() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let window = &config["app"]["windows"][0];
        assert_eq!(window["contentProtected"], true);
        assert_eq!(window["alwaysOnTop"], true);
    }
}
