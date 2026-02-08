#!/bin/bash
# Jot Development Helper Script

# Load nvm
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

# Use correct Node version
nvm use 22

# Set macOS deployment target for whisper-rs
export MACOSX_DEPLOYMENT_TARGET=10.15

# Kill any existing dev server
lsof -ti:5173 | xargs kill -9 2>/dev/null

echo "Starting Jot dev server..."
pnpm tauri dev
