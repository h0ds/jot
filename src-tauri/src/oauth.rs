use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

static CANCEL_LISTEN: AtomicBool = AtomicBool::new(false);

fn release_previous_listener(port: u16) {
    CANCEL_LISTEN.store(true, Ordering::SeqCst);
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    let _ = TcpStream::connect_timeout(&addr, Duration::from_millis(200));
    thread::sleep(Duration::from_millis(150));
    CANCEL_LISTEN.store(false, Ordering::SeqCst);
}

fn bind_listener(port: u16) -> Result<TcpListener, String> {
    let mut last_err = None;
    for _ in 0..12 {
        match TcpListener::bind(("127.0.0.1", port)) {
            Ok(listener) => return Ok(listener),
            Err(e) => {
                last_err = Some(e);
                let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
                let _ = TcpStream::connect_timeout(&addr, Duration::from_millis(200));
                thread::sleep(Duration::from_millis(120));
            }
        }
    }
    Err(format!(
        "Failed to bind OAuth listener on port {port}: {}. Close extra Letter windows and try Connect again.",
        last_err.map(|e| e.to_string()).unwrap_or_else(|| "port in use".into())
    ))
}

/// Bind the loopback port first, then open the Google auth URL, then wait for the redirect.
#[tauri::command]
pub async fn wait_oauth_callback(
    app: AppHandle,
    port: u16,
    auth_url: String,
) -> Result<String, String> {
    let listener = tauri::async_runtime::spawn_blocking(move || {
        release_previous_listener(port);
        bind_listener(port)
    })
    .await
    .map_err(|e| format!("OAuth bind task failed: {e}"))??;

    listener
        .set_nonblocking(true)
        .map_err(|e| format!("Failed to configure OAuth listener: {e}"))?;

    app.opener()
        .open_url(&auth_url, None::<&str>)
        .map_err(|e| format!("Failed to open browser: {e}"))?;

    tauri::async_runtime::spawn_blocking(move || {
        let deadline = Instant::now() + Duration::from_secs(300);
        let (mut stream, _) = loop {
            if CANCEL_LISTEN.load(Ordering::SeqCst) {
                return Err("Sign-in cancelled because Connect was clicked again.".into());
            }
            match listener.accept() {
                Ok(conn) => break conn,
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    if Instant::now() >= deadline {
                        return Err("OAuth callback timed out after 5 minutes".into());
                    }
                    thread::sleep(Duration::from_millis(50));
                }
                Err(e) => {
                    return Err(format!("OAuth callback failed: {e}"));
                }
            }
        };

        stream
            .set_nonblocking(false)
            .map_err(|e| format!("Failed to configure OAuth stream: {e}"))?;

        let mut buffer = [0u8; 8192];
        let n = stream
            .read(&mut buffer)
            .map_err(|e| format!("Failed to read OAuth callback: {e}"))?;
        let request = String::from_utf8_lossy(&buffer[..n]);
        let path = request
            .lines()
            .next()
            .and_then(|line| line.split_whitespace().nth(1))
            .ok_or_else(|| "Invalid OAuth callback request".to_string())?;

        let redirect_url = format!("http://127.0.0.1:{port}{path}");
        let query = path.split_once('?').map(|(_, q)| q).unwrap_or("");
        let has_code = query.split('&').any(|pair| pair.starts_with("code="));
        let has_error = query.split('&').any(|pair| pair.starts_with("error="));
        if !has_code && !has_error {
            let _ = stream.write_all(
                b"HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n<html><body><h2>Missing authorization code.</h2></body></html>",
            );
            return Err("OAuth callback missing code".into());
        }

        let body = if has_error {
            "<html><body><h2>Authorization failed</h2><p>You can close this window and return to Letter.</p></body></html>"
        } else {
            "<html><body><h2>Connected to Gmail</h2><p>You can close this window and return to Letter.</p></body></html>"
        };
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
            body.len(),
            body
        );
        let _ = stream.write_all(response.as_bytes());

        Ok(redirect_url)
    })
    .await
    .map_err(|e| format!("OAuth listener task failed: {e}"))?
}
