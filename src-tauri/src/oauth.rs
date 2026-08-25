use std::io::{Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use socket2::{Domain, Protocol, SockAddr, Socket, Type};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

static LISTEN_GEN: AtomicU64 = AtomicU64::new(0);
static HELD_SOCKET: Mutex<Option<Socket>> = Mutex::new(None);
static BIND_LOCK: Mutex<()> = Mutex::new(());

fn shutdown_held_socket() {
    if let Ok(mut slot) = HELD_SOCKET.lock() {
        if let Some(socket) = slot.take() {
            let _ = socket.shutdown(Shutdown::Both);
            drop(socket);
        }
    }
}

fn bind_loopback(preferred: u16) -> Result<TcpListener, String> {
    let _bind = BIND_LOCK
        .lock()
        .map_err(|_| "OAuth listener is busy. Try Connect again.".to_string())?;
    shutdown_held_socket();
    thread::sleep(Duration::from_millis(100));

    if let Ok(listener) = bind_once(preferred) {
        return Ok(listener);
    }

    for _ in 0..8 {
        shutdown_held_socket();
        thread::sleep(Duration::from_millis(120));
        if let Ok(listener) = bind_once(preferred) {
            return Ok(listener);
        }
    }

    bind_once(0).map_err(|e| {
        format!("Failed to bind OAuth listener on port {preferred} or an open local port: {e}")
    })
}

fn bind_once(port: u16) -> Result<TcpListener, String> {
    let socket = Socket::new(Domain::IPV4, Type::STREAM, Some(Protocol::TCP))
        .map_err(|e| format!("Failed to create OAuth socket: {e}"))?;
    socket
        .set_reuse_address(true)
        .map_err(|e| format!("Failed to configure OAuth socket: {e}"))?;
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    socket
        .bind(&SockAddr::from(addr))
        .map_err(|e| e.to_string())?;
    socket
        .listen(128)
        .map_err(|e| format!("Failed to listen for OAuth callback: {e}"))?;
    socket
        .set_nonblocking(true)
        .map_err(|e| format!("Failed to configure OAuth listener: {e}"))?;

    let held = socket
        .try_clone()
        .map_err(|e| format!("Failed to clone OAuth socket: {e}"))?;
    *HELD_SOCKET
        .lock()
        .map_err(|_| "OAuth listener lock poisoned".to_string())? = Some(held);

    Ok(socket.into())
}

fn is_cancelled(gen: u64) -> bool {
    LISTEN_GEN.load(Ordering::SeqCst) != gen
}

fn rewrite_loopback_port(auth_url: &str, from_port: u16, to_port: u16) -> String {
    if from_port == to_port {
        return auth_url.to_string();
    }
    auth_url
        .replace(
            &format!("127.0.0.1%3A{from_port}"),
            &format!("127.0.0.1%3A{to_port}"),
        )
        .replace(
            &format!("127.0.0.1:{from_port}"),
            &format!("127.0.0.1:{to_port}"),
        )
}

/// Bind the loopback port first, then open the Google auth URL, then wait for the redirect.
#[tauri::command]
pub async fn wait_oauth_callback(
    app: AppHandle,
    port: u16,
    auth_url: String,
) -> Result<String, String> {
    let gen = LISTEN_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    shutdown_held_socket();
    let (ready_tx, ready_rx) = mpsc::channel::<Result<u16, String>>();

    let join = tauri::async_runtime::spawn_blocking(move || {
        if is_cancelled(gen) {
            let _ = ready_tx.send(Err(
                "Sign-in cancelled because Connect was clicked again.".into(),
            ));
            return Err("Sign-in cancelled because Connect was clicked again.".into());
        }

        let (listener, bound_port) = match bind_loopback(port) {
            Ok(listener) => {
                let bound_port = listener
                    .local_addr()
                    .map(|addr| addr.port())
                    .unwrap_or(port);
                (listener, bound_port)
            }
            Err(e) => {
                let _ = ready_tx.send(Err(e.clone()));
                return Err(e);
            }
        };
        let _ = ready_tx.send(Ok(bound_port));

        let deadline = Instant::now() + Duration::from_secs(300);
        loop {
            if is_cancelled(gen) {
                shutdown_held_socket();
                return Err("Sign-in cancelled because Connect was clicked again.".into());
            }
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_nonblocking(false);
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
                    let mut buffer = [0u8; 8192];
                    let n = match stream.read(&mut buffer) {
                        Ok(n) => n,
                        Err(_) => continue,
                    };
                    if n == 0 {
                        continue;
                    }
                    let request = String::from_utf8_lossy(&buffer[..n]);
                    let path = request
                        .lines()
                        .next()
                        .and_then(|line| line.split_whitespace().nth(1));
                    let Some(path) = path else {
                        continue;
                    };

                    let redirect_url = format!("http://127.0.0.1:{bound_port}{path}");
                    let query = path.split_once('?').map(|(_, q)| q).unwrap_or("");
                    let has_code = query.split('&').any(|pair| pair.starts_with("code="));
                    let has_error = query.split('&').any(|pair| pair.starts_with("error="));
                    if !has_code && !has_error {
                        continue;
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
                    shutdown_held_socket();
                    return Ok(redirect_url);
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    if Instant::now() >= deadline {
                        shutdown_held_socket();
                        return Err("OAuth callback timed out after 5 minutes".into());
                    }
                    thread::sleep(Duration::from_millis(50));
                }
                Err(e) => {
                    shutdown_held_socket();
                    return Err(format!("OAuth callback failed: {e}"));
                }
            }
        }
    });

    let bound_port = match ready_rx.recv_timeout(Duration::from_secs(8)) {
        Ok(Ok(port)) => port,
        Ok(Err(e)) => {
            LISTEN_GEN.fetch_add(1, Ordering::SeqCst);
            shutdown_held_socket();
            let _ = join.await;
            return Err(e);
        }
        Err(_) => {
            LISTEN_GEN.fetch_add(1, Ordering::SeqCst);
            shutdown_held_socket();
            let _ = join.await;
            return Err("Timed out waiting for the OAuth listener to start.".into());
        }
    };

    let auth_url = rewrite_loopback_port(&auth_url, port, bound_port);

    if let Err(e) = app.opener().open_url(&auth_url, None::<&str>) {
        LISTEN_GEN.fetch_add(1, Ordering::SeqCst);
        shutdown_held_socket();
        let _ = join.await;
        return Err(format!("Failed to open browser: {e}"));
    }

    join.await
        .map_err(|e| format!("OAuth listener task failed: {e}"))?
}
