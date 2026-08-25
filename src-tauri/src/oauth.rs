use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::Duration;

/// Bind to 127.0.0.1:{port}, wait for a single Google OAuth redirect, return the full redirect URL.
#[tauri::command]
pub async fn wait_oauth_callback(port: u16) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let listener = TcpListener::bind(("127.0.0.1", port))
            .map_err(|e| format!("Failed to bind OAuth listener on port {port}: {e}"))?;
        listener
            .set_nonblocking(false)
            .map_err(|e| format!("Failed to configure OAuth listener: {e}"))?;
        listener
            .set_read_timeout(Some(Duration::from_secs(300)))
            .ok();

        let (mut stream, _) = listener
            .accept()
            .map_err(|e| format!("OAuth callback timed out or failed: {e}"))?;

        let mut buffer = [0u8; 4096];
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
            "<html><body><h2>Authorization failed</h2><p>You can close this window.</p></body></html>"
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
