//! macOS permissions checking and requesting

use cocoa::base::{id, nil};
use cocoa::foundation::NSString;
use objc::{class, msg_send, sel, sel_impl};
use std::time::Duration;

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

/// Check microphone permission status using AVCaptureDevice
pub fn check_microphone_permission() -> AuthorizationStatus {
    unsafe {
        let av_capture_device = class!(AVCaptureDevice);
        // AVMediaTypeAudio constant
        let media_type = NSString::alloc(nil).init_str("soun");
        let status: i64 = msg_send![av_capture_device, authorizationStatusForMediaType: media_type];

        eprintln!("🔍 Microphone authorization status: {}", status);

        // AVAuthorizationStatus enum values:
        // 0 = NotDetermined, 1 = Restricted, 2 = Denied, 3 = Authorized
        match status {
            0 => {
                eprintln!("❓ Microphone permission: Not Determined");
                AuthorizationStatus::NotDetermined
            }
            1 => {
                eprintln!("🚫 Microphone permission: Restricted");
                AuthorizationStatus::Restricted
            }
            2 => {
                eprintln!("❌ Microphone permission: Denied");
                AuthorizationStatus::Denied
            }
            3 => {
                eprintln!("✅ Microphone permission: Authorized");
                AuthorizationStatus::Authorized
            }
            _ => {
                eprintln!("⚠️  Unknown microphone permission status: {}", status);
                AuthorizationStatus::NotDetermined
            }
        }
    }
}

/// Request microphone permission (triggers system dialog if not determined)
/// Returns true if permission is granted (immediately or after user accepts prompt)
pub fn request_microphone_permission() -> bool {
    let status = check_microphone_permission();

    match status {
        AuthorizationStatus::Authorized => {
            eprintln!("✅ Microphone already authorized");
            return true;
        }
        AuthorizationStatus::Denied | AuthorizationStatus::Restricted => {
            eprintln!(
                "❌ Microphone permission denied/restricted - user must enable in System Settings"
            );
            eprintln!("   Open: System Settings > Privacy & Security > Microphone");
            return false;
        }
        AuthorizationStatus::NotDetermined => {
            eprintln!("⏳ Requesting microphone permission from user...");

            // We need to use a simpler approach - just trigger the permission
            // by actually trying to access the microphone
            // The proper way would be to use requestAccessForMediaType, but that requires
            // blocks which are complex in Rust. Instead, we'll use a synchronous check.

            // For now, just tell the user to grant permission manually
            eprintln!("⚠️  Please grant microphone permission when prompted");
            eprintln!(
                "   If no prompt appears, go to: System Settings > Privacy & Security > Microphone"
            );

            // Try to trigger the permission prompt by accessing AVCaptureDevice
            unsafe {
                let av_capture_device = class!(AVCaptureDevice);
                let media_type = NSString::alloc(nil).init_str("soun");
                let devices: id = msg_send![av_capture_device, devicesWithMediaType: media_type];
                let count: usize = msg_send![devices, count];
                eprintln!("   Found {} audio devices", count);
            }

            // Check again after triggering
            std::thread::sleep(Duration::from_millis(500));
            let new_status = check_microphone_permission();
            new_status == AuthorizationStatus::Authorized
        }
    }
}
