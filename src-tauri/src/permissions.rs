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
        if CGPreflightScreenCaptureAccess() {
            AuthorizationStatus::Authorized
        } else {
            AuthorizationStatus::Denied
        }
    }
}

/// Request screen recording permission (triggers system dialog)
pub fn request_screen_recording_permission() -> bool {
    unsafe { CGRequestScreenCaptureAccess() }
}
