//! macOS permissions handling

#[cfg(target_os = "macos")]
pub fn request_microphone_permission() {
    use cocoa::base::nil;
    use cocoa::foundation::NSString;
    use objc::runtime::Object;
    use objc::{class, msg_send, sel, sel_impl};
    
    unsafe {
        let av_capture_device_class = class!(AVCaptureDevice);
        let media_type_audio: *mut Object = msg_send![class!(AVMediaType), audio];
        
        // Request access for audio (microphone)
        let _: () = msg_send![av_capture_device_class, requestAccessForMediaType:media_type_audio completionHandler:nil];
    }
}

#[cfg(not(target_os = "macos"))]
pub fn request_microphone_permission() {
    // No-op on non-macOS platforms
}
