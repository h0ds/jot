use std::process::Command;

fn main() {
    // Build Tauri
    tauri_build::build();

    // Add rpath for Swift runtime libraries (needed for screencapturekit)
    // The screencapturekit crate uses Swift for the bridge, and needs Swift Concurrency
    #[cfg(target_os = "macos")]
    {
        // Add rpath for system Swift runtime
        println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");

        // Add rpath for Xcode/CommandLineTools Swift runtime
        if let Ok(output) = Command::new("xcode-select").arg("-p").output() {
            if output.status.success() {
                let dev_path = String::from_utf8_lossy(&output.stdout).trim().to_string();

                // Swift 5.5+ path (for Swift Concurrency)
                let swift_55_path = format!("{}/usr/lib/swift-5.5/macosx", dev_path);
                println!("cargo:rustc-link-arg=-Wl,-rpath,{}", swift_55_path);

                // Standard Swift path
                let swift_path = format!("{}/usr/lib/swift/macosx", dev_path);
                println!("cargo:rustc-link-arg=-Wl,-rpath,{}", swift_path);

                // Xcode toolchain path (if using full Xcode)
                if dev_path.contains("Xcode.app") {
                    let toolchain_path = format!(
                        "{}/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift/macosx",
                        dev_path
                    );
                    println!("cargo:rustc-link-arg=-Wl,-rpath,{}", toolchain_path);

                    let toolchain_55_path = format!(
                        "{}/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift-5.5/macosx",
                        dev_path
                    );
                    println!("cargo:rustc-link-arg=-Wl,-rpath,{}", toolchain_55_path);
                }
            }
        }
    }
}
