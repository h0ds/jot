#!/bin/bash
# Re-sign Jot.app with correct bundle identifier for TCC permissions

APP_PATH="src-tauri/target/release/bundle/macos/Jot.app"

if [ -d "$APP_PATH" ]; then
    echo "Re-signing Jot.app with com.jot.app identifier..."
    codesign --force --deep --sign - --identifier "com.jot.app" "$APP_PATH"
    echo "✅ App re-signed successfully"
    codesign -dvvv "$APP_PATH" 2>&1 | grep "Identifier="
else
    echo "❌ App not found at $APP_PATH"
    exit 1
fi
