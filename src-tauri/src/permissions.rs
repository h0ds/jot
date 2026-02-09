//! macOS permissions checking and requesting

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum AuthorizationStatus {
    NotDetermined,
    Restricted,
    Denied,
    Authorized,
}

// CoreGraphics C FFI declarations for screen capture permission checking
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
}

/// Check screen recording permission status without triggering a prompt
pub fn check_screen_recording_permission() -> AuthorizationStatus {
    unsafe {
        // CGPreflightScreenCaptureAccess is a C function, not Objective-C
        let result = CGPreflightScreenCaptureAccess();
        eprintln!("🔍 CGPreflightScreenCaptureAccess() returned: {}", result);
        if result {
            eprintln!("✅ Screen Recording permission check: Authorized");
            AuthorizationStatus::Authorized
        } else {
            eprintln!("❌ Screen Recording permission check: Denied");
            AuthorizationStatus::Denied
        }
    }
}

/// Request screen recording permission (triggers system dialog)
pub fn request_screen_recording_permission() -> bool {
    unsafe { CGRequestScreenCaptureAccess() }
}
