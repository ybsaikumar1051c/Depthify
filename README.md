# Depthify

Android app that turns a photo into a depth-effect wallpaper. The clock sits **behind** the subject, and the scene moves in **3D** as you tilt the phone. All AI runs **on the phone, offline**. There is no API key, no account and no server.

| Feature | Where it lives |
|---|---|
| AI depth map (MiDaS v2.1 small, ONNX) | `modules/depthify-native/.../DepthPipeline.kt`, `OnnxModel.kt` |
| AI subject cut-out (U²-Net portable, ONNX) | same |
| Clock-behind-subject effect | `DepthRenderer.kt` (draw order: background → mid → **clock** → subject) |
| 3D gyroscope parallax | `TiltSensor.kt` (Kotlin), `useTilt.ts` + `WallpaperPreview.tsx` |
| Touch / home-page parallax, background blur, subject shadow, 3D zoom on wake | `DepthWallpaperService.kt`, `DepthRenderer.kt`, `Blur.kt` |
| Auto-change wallpaper (every lock / hourly / daily) | `Rotation.kt`, `HomeScreen.tsx` |
| Always-On Display image export (Samsung AOD → Image) | `renderAodImage` in `DepthifyNativeModule.kt` |
| Live wallpaper (clock with seconds, synced to system time, time zone and date changes) | `DepthWallpaperService.kt`, `ClockRenderer.kt` |
| 20 wake-up animations on power-button wake (clock and date animate separately, random mode, in-app preview) | `WakeAnimation.kt` (ValueAnimator), `DepthPreviewView.kt`, `src/animations.ts` |
| Drag / pinch / twist the clock and date, alignment, no-overlap snapping | `WallpaperPreview.tsx`, `src/clockLayout.ts` ⇄ `ClockLayout` in `ClockRenderer.kt` |
| Stretch the clock and date freely (drag handles or sliders, 50–300% wide / tall) | `WallpaperPreview.tsx`, `ClockLayer.tsx` ⇄ `ClockRenderer.kt` |
| AI suggestions: scene, subject, depth, colours, best clock area → look, placement, 3D effects, animations (offline) | `WallpaperAnalyzer.kt`, `src/aiSuggest.ts`, AI tab in `EditorScreen.tsx` |
| Lock screen follows the editor automatically when the edited wallpaper is live | `syncLive` in `DepthifyNativeModule.kt` |
| Manual brush / erase / undo | `WallpaperPreview.tsx` (touch) → `DepthPipeline.applyStrokes` |
| 19 clock styles (digital, tall, glass, vertical, neon, luxury, gradient, two-tone, outline, flip, analog…), 16 fonts | `src/clockStyles.ts`, `src/fonts.ts` ⇄ `Fonts.kt`, `ClockRenderer.kt` |
| Date editor (9 formats, font, size, colour, spacing, attached/free) and info line (greeting, battery, alarm, day progress) | `EditorScreen.tsx`, `ClockRenderer.kt` |
| Saved wallpapers (reopen and edit) and clock presets | `EditorScreen.tsx` autosave → `state.json`; presets in the app's private store |
| Export: PNG to gallery, static home/lock, live | `DepthifyNativeModule.kt` |
| Dark AMOLED UI | `src/theme.ts` (pure `#000` surfaces) |

Stack: Expo SDK 52 (prebuild + dev client, **not** Expo Go), React Native 0.76, TypeScript, Kotlin Expo Module, ONNX Runtime Android 1.20. Requires Android 10 or newer (minSdk 29).

```
App.tsx                         screen switch (Home ⇄ Editor)
src/screens/                    HomeScreen (pick photo, saved wallpapers), EditorScreen (Clock/Date/Effects/Info/Brush/Depth/3D/Export)
src/components/                 WallpaperPreview (layers+parallax+brush+gestures), ClockLayer (SVG mirror of ClockRenderer.kt), Slider, ui
modules/depthify-native/        local Expo module, autolinked
  index.ts                      typed JS API
  android/src/main/java/...     Kotlin: AI pipeline, renderer, wallpaper service, gyroscope
  android/src/main/assets/models/   depth.onnx + segment.onnx (downloaded, not committed)
plugins/withReleaseSigning.js   injects your release keystore into the generated Gradle file
scripts/download-models.mjs     fetches the AI models
.github/workflows/android-release.yml   free CI: tag → signed APK → GitHub Release
docs/index.html                 free download page (GitHub Pages)
```

---

## 1. One-time setup (Windows)

1. **Node.js 20 LTS** (Node 18 works with SDK 52, but Node 20 is what CI uses).
2. **JDK 17**: the JDK bundled with Android Studio works.
3. **Android Studio**: install the SDK, Platform 35, Build-Tools and the **NDK** (SDK Manager → SDK Tools → *NDK (Side by side)*), then accept the licenses.
4. Set the environment variable (PowerShell, then restart the terminal):
   ```powershell
   setx ANDROID_HOME "$env:LOCALAPPDATA\Android\Sdk"
   ```
5. Install the project and the models:
   ```powershell
   npm install
   npm run models      # ~70 MB: MiDaS small + U2-Netp into the module's assets
   ```
   Without the models the app still runs, but it uses a much weaker heuristic depth and mask. The home screen shows *fallback*.

## 2. Run on your phone (development)

Turn on USB debugging on the phone, plug it in, then:

```powershell
npx expo run:android       # prebuild + build + install the dev client
# later, for JS-only changes:
npm start
```

`android/` is **generated** by `expo prebuild`. Don't edit it by hand. Change `app.json`, `plugins/` or `modules/` instead, then run `npm run prebuild`.

## 3. Build the APK locally

### 3a. Create your release key (once, and keep it safe)

You must sign every future update with the **same key**. If you lose it, users have to uninstall before they can install a new version.

```powershell
keytool -genkeypair -v -keystore C:\keys\depthify-release.jks -alias depthify -keyalg RSA -keysize 2048 -validity 10000
```

Tell Gradle where it is. Add these lines to `%USERPROFILE%\.gradle\gradle.properties`, which is outside the repo:

```properties
DEPTHIFY_KEYSTORE_FILE=C:/keys/depthify-release.jks
DEPTHIFY_KEYSTORE_PASSWORD=your-store-password
DEPTHIFY_KEY_ALIAS=depthify
DEPTHIFY_KEY_PASSWORD=your-key-password
```

If these are missing, the release APK is signed with the debug key. That's fine for testing but not for distribution.

### 3b. Build

```powershell
npm run build:apk
```

Output: `android\app\build\outputs\apk\release\app-release.apk` (~130 MB for 64-bit only, ~150 MB with both CPU architectures; the AI models are ~70 MB of that). For a smaller test build that runs only on 64-bit phones, use `-PreactNativeArchitectures=arm64-v8a`.

Install on a connected phone with `adb install -r android\app\build\outputs\apk\release\app-release.apk`.

## 4. Free deployment (APK only, no Play Store, no server)

The repo already contains everything for a **100% free** pipeline:

```
git tag v1.0.0  →  GitHub Actions (free runners) builds + signs APK  →  GitHub Release
                                                                          ↓
                         https://<you>.github.io/Depthify  (GitHub Pages "Download APK" button)
```

**Once:**

1. Create a GitHub repo named `Depthify` and push this project:
   ```powershell
   git add . ; git commit -m "Depthify starter" ; git branch -M main
   git remote add origin https://github.com/<you>/Depthify.git ; git push -u origin main
   ```
2. Add the signing key as repo secrets (**Settings → Secrets and variables → Actions → New repository secret**):
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\keys\depthify-release.jks")) | Set-Clipboard
   ```
   | Secret | Value |
   |---|---|
   | `DEPTHIFY_KEYSTORE_BASE64` | paste the clipboard |
   | `DEPTHIFY_KEYSTORE_PASSWORD` | store password |
   | `DEPTHIFY_KEY_ALIAS` | `depthify` |
   | `DEPTHIFY_KEY_PASSWORD` | key password |
3. Turn on the download page: **Settings → Pages → Deploy from a branch → `main` / `/docs`**.

**Every release:**

```powershell
git tag v1.0.1
git push origin v1.0.1
```

About 15–25 minutes later the release page has `Depthify.apk`, `Depthify-1.0.1.apk` and `SHA256SUMS.txt`. The version name comes from the tag. The versionCode is the CI run number, so it always increases and phones accept the update.

Permanent links to share:
- Latest APK: `https://github.com/<you>/Depthify/releases/latest/download/Depthify.apk`
- Download page: `https://<you>.github.io/Depthify/`

Costs: public repos get unlimited Actions minutes. Private repos get 2,000 free minutes a month, which is roughly 80+ builds. Releases and Pages are free. Other free options: **Firebase App Distribution** for invite-only beta testers, or share the APK file through Google Drive.

> Sideloading note: users must allow *Install unknown apps* for their browser. Google Play publishing is separate and has a one-time US$25 fee.

## 5. How the AI works

1. The photo is decoded with EXIF rotation and downscaled to 1600 px.
2. **Depth**: MiDaS small takes a 256×256 ImageNet-normalized NCHW input and outputs inverse depth. The output is min-max normalized (white = near) and upscaled bilinearly.
3. **Subject**: U²-Netp takes 320×320 and outputs saliency. It is upscaled, weighted by depth so far-away clutter drops out, then sharpened with a sigmoid into an alpha matte.
4. The pipeline writes `source.jpg`, `depth.png`, `mask_*.png`, `fg_*.png` (subject cut-out) and `mid.png` (pixels nearer than the median depth, used as the middle parallax plane).
5. Brush and erase strokes go to Kotlin as normalized polylines, get painted into the mask with a soft-edge round brush, and the cut-out is rebuilt.

To swap in a stronger model, such as Depth Anything V2 Small ONNX (Apache-2.0), save it as `depth.onnx`. Any model with NCHW `[1,3,H,W]` input and `[1,H,W]`/`[1,1,H,W]` output works without code changes, because `OnnxModel.kt` reads the input size from the model.

## 6. Known limits / next steps

- **Always-On Display:** apps cannot draw on the AOD. Depthify exports an AOD image instead; tapping the AOD opens the lock screen, which plays the wake animation.
- **Lock screen clock:** Android doesn't let apps hide the system lock-screen clock. The ticking clock behind the subject works best on the home screen, or on lock screens that let you choose a minimal clock.
- Parallax uses 3 layers, 2.5D, without inpainting. At high strength you can see a faint edge "ghost" behind the subject. Next step: an OpenGL ES depth-displacement shader with background inpainting (for example LaMa ONNX).
- Static images can't tick. That is why static home/lock exports leave the clock out by default; only the live wallpaper keeps the right time.

## Licenses

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The AI model licenses (MIT, Apache-2.0) allow bundling. Keep the notices in your releases.
