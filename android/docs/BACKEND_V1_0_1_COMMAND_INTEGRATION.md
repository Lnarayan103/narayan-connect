# Narayan Connect Gateway — Backend v1.0.1 Integration

## Implemented
- Backend contract version pinned to 1.0.1.
- Added authenticated REST calls:
  - POST /api/v1/calling/gateway-status
  - GET /api/v1/calling/commands/pending
  - POST /api/v1/calling/commands/{id}/ack
- Added Socket.IO listener for gateway.command and retained the full command payload for processing.
- On server.ready, the Android gateway reports transport readiness and its currently advertised capability flags.
- Commands dial, answer, reject, and hangup are dispatched to NativeCallController.
- Command states are acknowledged as accepted, executing, and then succeeded/failed.
- Unknown commands and missing dial numbers fail explicitly.
- If Android only opens ACTION_DIAL and requires user confirmation, the gateway reports USER_CONFIRMATION_REQUIRED rather than claiming that a call was placed.
- Pending-command polling is also run after server.ready and during the periodic gateway sync loop.
- Duplicate command delivery is guarded in-process by command ID.

## Capability truthfulness
- Two-way cellular audio remains false.
- Native call-control capability flags are conservative until Android permissions and the OnePlus CPH2467 hardware path are physically verified.
- Windows hotspot/ICS control is not implemented by this Android gateway.

## Validation performed
- Gradle :app:compileDebugKotlin — successful.
- Gradle test — successful (15 unit tests).
- Gradle assembleDebug — successful.
- Debug APK generated at app/build/outputs/apk/debug/app-debug.apk.

## Not yet verified
- Pairing against the live Windows backend from the handset.
- Live Socket.IO connection and actual command round-trip on OnePlus CPH2467.
- SIM selection and incoming/outgoing call controls on the handset.
- Installation confirmation on the handset.
- Cellular audio bridge and Windows hotspot sharing.

A successful build is not evidence that live calling, audio bridging, or hotspot control works.
