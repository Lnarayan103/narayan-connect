# Physical-Device Verification Guide — OnePlus CPH2467 (Android 16 / SDK 36)

Because an Android emulator cannot access real SIM modems, USB RNDIS tethering, carrier voice audio HALs, or physical Wi-Fi + USB simultaneous routing, execute every test below on the physical **OnePlus CPH2467** before declaring hardware readiness.

## 1. Prerequisites
1. Configure `narayan-connect-backend` v1.0.0 on the Windows 11 Pro PC with HTTPS enabled on its LAN/USB interface and install the trusted CA certificate on the OnePlus CPH2467.
2. Install the debug APK built by `./gradlew assembleDebug` (`app/build/outputs/apk/debug/app-debug.apk`).
3. Verify the custom adaptive launcher icon and splash screen render properly.

## 2. Pairing & Security Verification
- [ ] Generate a `master` one-time pairing token on the Windows PC (`POST /api/v1/pairing/token`).
- [ ] Open **Pairing** on the phone, grant `CAMERA`, and scan the QR code (and also test manual token paste).
- [ ] Confirm `POST /api/v1/pairing/complete` succeeds with `deviceType = master_android` and displays the backend-assigned Device UUID.
- [ ] Verify Logcat contains **zero** access tokens, pairing tokens, private keys, or full phone numbers.
- [ ] Test an untrusted/self-signed HTTPS certificate and verify the app rejects it with `TLS_CERT_FAILURE`.
- [ ] Revoke the device on the Windows PC and verify the app receives `device.revoked` (or HTTP 401), stops reconnecting, and marks the session revoked.

## 3. SIM & Multi-SIM Verification
- [ ] Open **SIM Manager** and grant `READ_PHONE_STATE` + `READ_PHONE_NUMBERS`.
- [ ] Verify SIM 1 and (if inserted) SIM 2 display accurate carrier name, SIM state, subscription ID, network type (5G NR / 4G LTE), roaming flag, and signal dBm/level.
- [ ] Switch preferred dialing SIM between SIM 1 and SIM 2 and confirm outgoing calls use the chosen SIM.

## 4. Incoming / Outgoing Calling & Telecom Role Verification
- [ ] **Without Default Dialer role:** Place an incoming call to the phone; verify call state updates (`RINGING` → `ACTIVE` → `DISCONNECTED`) and check `POST /api/v1/calling/gateway-events` on the PC backend.
- [ ] **With Default Dialer role:** Tap **Enable Full Controls (Default Dialer)** in **Calling** and approve `RoleManager.ROLE_DIALER`.
- [ ] Verify `GatewayInCallService` binds and test **Answer**, **Reject**, **End Call**, **Mute**, and **Speaker** during real cellular calls.
- [ ] Place a native outgoing call from the dial pad and confirm it only dials upon explicit button press.
- [ ] Tap **Test /dial** and verify backend HTTP 501 is surfaced honestly as unsupported (never reported as a successful call).

## 5. Audio Bridge Capability Verification
- [ ] Open **Audio Bridge** and verify `AudioBridgeCapabilityChecker` reports `privileged_access_required` on stock OnePlus CPH2467 (Android 16) because `CAPTURE_AUDIO_OUTPUT` is restricted to system-signed apps.
- [ ] Grant `RECORD_AUDIO` and tap **Run Local Mic Probe** to verify local microphone PCM hardware works without recording to disk.
- [ ] If testing an external USB-C audio interface, plug it in, tap **Re-Inspect**, and confirm status transitions to `testing_required` under `ExternalHardwareAudioBridgeProvider`.
- [ ] **Do not mark two-way call audio supported** unless live uplink + downlink voice is verified end-to-end in a real cellular call.

## 6. USB Tethering, Wi-Fi & Simultaneous Topology Test
Target topology: `Phone SIM → USB tether → Windows PC → Windows Mobile Hotspot → Clients`
- [ ] Connect phone to Windows 11 PC via USB and enable **USB Tethering**.
- [ ] Open **Connectivity** and verify `USB Tethering` interface (`rndis0` / `ncm0` / `usb0`) and IPv4 address appear.
- [ ] Enable Wi-Fi on the phone connected to the Windows Mobile Hotspot / LAN simultaneously while USB tethering stays active; verify whether OnePlus CPH2467 maintains both interfaces simultaneously and whether the PC backend is reachable without duplicate gateway events.
- [ ] Toggle Airplane Mode / drop Wi-Fi for 20 seconds, restore connectivity, and verify exponential backoff reconnection and automatic flush of any queued Room call events.

## 7. Foreground Service & Battery Optimization
- [ ] Tap **Start Gateway** on Dashboard; verify persistent notification displays `Gateway Running`, backend status, and the **Stop Gateway** button.
- [ ] Lock the screen for 15+ minutes on OnePlus OxygenOS (Android 16) and confirm heartbeats continue (if OxygenOS restricts background data, document whitelisting in Battery Optimization settings).
- [ ] Tap **Stop Gateway** in the notification and verify the service stops cleanly and does not silently restart.
