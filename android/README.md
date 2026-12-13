# Narayan Connect Gateway (Android)

Native Android companion gateway for the Windows + Node.js **Narayan Connect** backend (`narayan-connect-backend` v1.0.0).

## Key Capabilities
- **Secure Master Pairing & Auth:** QR scanner (CameraX + ZXing) and manual pairing token entry against `POST /api/v1/pairing/complete` (`deviceType = master_android`, `role = master`). Credentials are encrypted with **Android Keystore AES-256-GCM** and never stored in plaintext SharedPreferences or logged.
- **Realtime Socket.IO + REST Telemetry:** Connects to the Windows PC backend with `{ auth: { token } }`, listens to all 12 documented server events, sends periodic REST & Socket.IO heartbeats, reports genuine phone network interfaces (`POST /api/v1/network/report`), and reconnects with exponential backoff + jitter.
- **SIM & Native Telecom Integration:** Multi-SIM detection (`TelephonyManager`, `SubscriptionManager`, `TelephonyCallback`), native outgoing calls (`TelecomManager.placeCall` with SIM selection), full `GatewayInCallService` when the user grants `RoleManager.ROLE_DIALER`, and deduplicated call-state event syncing (`POST /api/v1/calling/gateway-events`) via an encrypted Room outbox.
- **Truthful Audio Bridge Inspection:** `AudioBridgeCapabilityChecker` and `AudioBridgeProvider` inspect OS privilege boundaries (`CAPTURE_AUDIO_OUTPUT`), audio routes, and external USB audio interfaces without faking cellular PCM capture.
- **USB & Wi-Fi Connectivity + Foreground Service:** Monitors USB tethering (`rndis`/`usb`/`ncm`), Wi-Fi LAN, battery, and active transport priority inside a visible `dataSync` foreground service with an explicit **Stop Gateway** notification action.

## SDK & Package Configuration
- **Minimum SDK:** `26` (Android 8.0) — practical baseline supporting `NotificationChannel`, adaptive icons, `TelephonyManager` multi-SIM APIs, `ANSWER_PHONE_CALLS`, and modern Android Keystore AES-GCM.
- **Compile / Target SDK:** `36` (Android 16), matching OnePlus CPH2467.
- **Source Packages:** Modular MVVM architecture under `com.narayan.connect.gateway.{core,security,backend,telephony,audio,connectivity,gateway,ui}` with Android resource namespace kept at `com.example` and unique `applicationId = com.aistudio.narayangateway.kqvxpm`.

## Build, Test & Debug APK Commands

```bash
./gradlew test
./gradlew assembleDebug
```

Expected Debug APK output:
`app/build/outputs/apk/debug/app-debug.apk`

(Run `./gradlew clean` only when performing a full fresh rebuild.)

## Release Build & Signing Instructions
Never commit `.jks` keystores or signing passwords to Git.

1. Generate a release keystore outside the repository:
   ```bash
   keytool -genkeypair -v -keystore ~/narayan-gateway-upload.jks -alias upload \
     -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Supply signing credentials via environment variables (already wired in `app/build.gradle.kts`):
   ```bash
   export KEYSTORE_PATH="$HOME/narayan-gateway-upload.jks"
   export STORE_PASSWORD="<store-password>"
   export KEY_PASSWORD="<key-password>"
   ./gradlew assembleRelease
   ```
3. Release artifacts will be produced under `app/build/outputs/apk/release/` (or `bundleRelease` for `.aab`).

## Additional Documentation
- [Backend Integration & v2.0 Contract Proposal](docs/BACKEND_INTEGRATION.md)
- [OnePlus CPH2467 (Android 16) Physical-Device Verification Guide](docs/PHYSICAL_DEVICE_TEST_GUIDE.md)
