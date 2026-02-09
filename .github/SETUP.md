# GitHub Actions Setup Guide

This document explains how to configure GitHub Actions for automated building, testing, and releasing Jot.

## Current Workflows

### 1. **CI (Continuous Integration)** - `.github/workflows/ci.yml`
**Triggers**: Push to `main` or `develop`, Pull Requests

**Jobs**:
- ✅ Lint & Type Check (ESLint + TypeScript)
- ✅ Build Frontend (Vite)
- ✅ Check Rust Build (macOS runner only - ScreenCaptureKit dependency)

**Status**: Ready to use (no secrets required)

---

### 2. **PR Checks** - `.github/workflows/pr-checks.yml`
**Triggers**: Pull request opened/updated

**Jobs**:
- ✅ Count console statements (warns if > 100)
- ✅ Check bundle size (warns if > 3MB)
- ✅ Comment PR with build summary

**Status**: Ready to use (no secrets required)

---

### 3. **Release** - `.github/workflows/release.yml`
**Triggers**: 
- Push tags matching `v*` (e.g., `v0.1.0`)
- Manual workflow dispatch

**Jobs**:
- Create GitHub Release (draft)
- Build macOS binaries (Apple Silicon + Intel)
- Re-sign app bundle
- Publish release

**Status**: ⚠️ Requires configuration (see below)

---

## Release Workflow Configuration

### Option A: Ad-Hoc Signing (No Apple Developer Account)

**What you get:**
- ✅ Builds work on GitHub Actions
- ✅ You can distribute the .app/.dmg yourself
- ❌ Users will see "unidentified developer" warning
- ❌ Cannot distribute via App Store

**Setup** (no configuration needed):
The workflow will use ad-hoc signing (`-`), same as local builds.

**Usage**:
```bash
# Create and push a tag
git tag v0.1.0
git push origin v0.1.0

# GitHub Actions will:
# 1. Build for aarch64 (Apple Silicon) 
# 2. Build for x86_64 (Intel)
# 3. Run resign.sh
# 4. Create draft release with DMG files
```

---

### Option B: Proper Code Signing (Apple Developer Account Required)

**What you get:**
- ✅ No "unidentified developer" warning
- ✅ Users can right-click > Open to trust app
- ✅ Can notarize app for extra trust
- ❌ Requires $99/year Apple Developer membership

**Prerequisites:**
1. Apple Developer account ($99/year)
2. Developer ID Application certificate

**Setup Steps:**

#### 1. Export Your Certificate

On your Mac:
```bash
# Open Keychain Access
open -a "Keychain Access"

# Find "Developer ID Application: Your Name (TEAM_ID)"
# Right-click > Export "Developer ID Application..."
# Save as certificate.p12 with a password
```

#### 2. Encode Certificate as Base64

```bash
# Encode the certificate
base64 -i certificate.p12 -o certificate_base64.txt

# Copy the contents of certificate_base64.txt
cat certificate_base64.txt
```

#### 3. Add GitHub Secrets

Go to: `https://github.com/YOUR_USERNAME/jot/settings/secrets/actions`

Add these secrets:

| Secret Name | Value |
|-------------|-------|
| `APPLE_CERTIFICATE` | Contents of `certificate_base64.txt` |
| `APPLE_CERTIFICATE_PASSWORD` | Password you set when exporting .p12 |
| `APPLE_SIGNING_IDENTITY` | Your certificate name (e.g., "Developer ID Application: John Doe (ABC123XYZ)") |
| `APPLE_TEAM_ID` | Your 10-character Team ID (find at https://developer.apple.com/account) |

**Optional (for notarization):**

| Secret Name | Value |
|-------------|-------|
| `APPLE_ID` | Your Apple ID email |
| `APPLE_PASSWORD` | App-specific password (generate at https://appleid.apple.com) |

#### 4. Update `release.yml`

Uncomment the Apple signing environment variables:

```yaml
- name: Build Tauri app
  uses: tauri-apps/tauri-action@v0
  env:
    GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
    APPLE_CERTIFICATE: ${{ secrets.APPLE_CERTIFICATE }}
    APPLE_CERTIFICATE_PASSWORD: ${{ secrets.APPLE_CERTIFICATE_PASSWORD }}
    APPLE_SIGNING_IDENTITY: ${{ secrets.APPLE_SIGNING_IDENTITY }}
    APPLE_ID: ${{ secrets.APPLE_ID }}  # Optional
    APPLE_PASSWORD: ${{ secrets.APPLE_PASSWORD }}  # Optional
    APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}
```

---

## Creating a Release

### Automatic (Tag Push)

```bash
# Ensure you're on main branch with latest changes
git checkout main
git pull

# Create annotated tag
git tag -a v0.1.0 -m "Release v0.1.0 - Initial release"

# Push tag to trigger workflow
git push origin v0.1.0
```

### Manual (GitHub UI)

1. Go to: `https://github.com/YOUR_USERNAME/jot/actions/workflows/release.yml`
2. Click "Run workflow"
3. Select branch: `main`
4. Click "Run workflow"

---

## What Happens During Release

1. **Create Release Job**
   - Creates a draft GitHub Release
   - Uses tag version (e.g., `v0.1.0`)

2. **Build Tauri Job** (runs twice in parallel)
   - **Build aarch64** (Apple Silicon M1/M2/M3)
     - Builds `Jot.app` and `Jot_0.1.0_aarch64.dmg`
     - Runs `resign.sh` for entitlements
     - Uploads to release
   
   - **Build x86_64** (Intel Macs)
     - Builds `Jot.app` and `Jot_0.1.0_x86_64.dmg`
     - Uploads to release

3. **Publish Release Job**
   - Marks release as published (no longer draft)

---

## Release Artifacts

After a successful release, you'll have:

```
GitHub Release v0.1.0
├── Jot_0.1.0_aarch64.dmg    (Apple Silicon, ~9 MB)
├── Jot_0.1.0_x86_64.dmg     (Intel, ~9 MB)
└── Source code (zip/tar.gz) (automatic)
```

Users download the appropriate DMG for their Mac:
- **M1/M2/M3 Macs** → `aarch64.dmg`
- **Intel Macs** → `x86_64.dmg`

---

## Troubleshooting

### Build fails with "Screen Recording permission required"

**Cause**: GitHub Actions runners don't have Screen Recording permission (only needed at runtime, not build time)

**Fix**: Already handled - builds succeed, permission only required when app runs

---

### "Invalid code signing" error

**Cause**: Certificate secrets not configured correctly

**Fix**:
1. Verify `APPLE_CERTIFICATE` is base64-encoded .p12
2. Verify `APPLE_CERTIFICATE_PASSWORD` matches export password
3. Check `APPLE_SIGNING_IDENTITY` matches certificate name exactly

Test locally:
```bash
# List signing identities
security find-identity -v -p codesigning

# Should show:
# 1) ABC123... "Developer ID Application: Your Name (TEAMID)"
```

---

### Build times out after 60 minutes

**Cause**: Whisper model compilation is slow

**Fix**: Already optimized with Rust caching (~45 min total)

---

### Release draft not publishing

**Cause**: `publish-release` job failed

**Fix**: Check GitHub Actions logs for `publish-release` job

---

## Testing Workflows Locally

### Test CI workflow:
```bash
pnpm lint
pnpm tsc -b
pnpm build
cd src-tauri && cargo check
```

### Test release build:
```bash
export MACOSX_DEPLOYMENT_TARGET=10.15
pnpm tauri build
./resign.sh
```

### Test code signing:
```bash
# Check app signature
codesign -dv --verbose=4 src-tauri/target/release/bundle/macos/Jot.app

# Verify entitlements
codesign -d --entitlements - src-tauri/target/release/bundle/macos/Jot.app
```

---

## Workflow Status Badges

Add these to your README.md:

```markdown
![CI](https://github.com/YOUR_USERNAME/jot/actions/workflows/ci.yml/badge.svg)
![Release](https://github.com/YOUR_USERNAME/jot/actions/workflows/release.yml/badge.svg)
```

---

## Platform Support

**Current**: macOS only (ScreenCaptureKit dependency)

**Future** (requires code changes):
- **Windows**: Replace ScreenCaptureKit with Windows Audio APIs
- **Linux**: Replace ScreenCaptureKit with PulseAudio/PipeWire

To add Windows/Linux builds:
1. Implement alternative audio capture for each platform
2. Add platform matrix to `release.yml`:
   ```yaml
   matrix:
     include:
       - platform: macos-latest
         args: '--target aarch64-apple-darwin'
       - platform: windows-latest
         args: '--target x86_64-pc-windows-msvc'
       - platform: ubuntu-latest
         args: '--target x86_64-unknown-linux-gnu'
   ```

---

## Security Notes

- ✅ Secrets are encrypted and never exposed in logs
- ✅ Certificate password is masked in GitHub Actions output
- ✅ Signing happens in isolated GitHub-hosted runners
- ⚠️ Never commit certificates or passwords to git
- ⚠️ Rotate `APPLE_PASSWORD` (app-specific) annually

---

## Cost Estimate

**GitHub Actions (Free tier)**:
- ✅ 2,000 minutes/month for public repos
- ✅ 500 MB artifact storage
- Typical release build: ~90 minutes (2 platforms × 45 min)
- You can release ~22 times/month for free

**Apple Developer Account**:
- Required for proper signing: $99/year

---

## Quick Start Checklist

- [ ] Repository is public or has Actions enabled
- [ ] CI workflow passing on `main` branch
- [ ] (Optional) Apple Developer account + certificates configured
- [ ] `tauri.conf.json` version matches planned tag
- [ ] `CHANGELOG.md` updated with release notes
- [ ] Create tag: `git tag v0.1.0 && git push origin v0.1.0`
- [ ] Monitor: https://github.com/YOUR_USERNAME/jot/actions
- [ ] Publish draft release when builds complete

---

## Need Help?

- **GitHub Actions Docs**: https://docs.github.com/en/actions
- **Tauri Actions**: https://github.com/tauri-apps/tauri-action
- **Apple Code Signing**: https://developer.apple.com/support/code-signing/
- **Jot Issues**: https://github.com/YOUR_USERNAME/jot/issues
