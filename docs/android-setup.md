# Android Elder App Setup & Real-Device Matrix (M8A)

Covers SPEC R-6.5(a), R-6.5(d), R-6.5a, and R-6.5b using Capacitor wrapping `apps/web` (`/elder`).

## Build APK (run on a machine with Android Studio / JDK 17+)
```bash
pnpm --filter @smriti/web build
cd apps/web
pnpm add @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
```
APK output: `apps/web/android/app/build/outputs/apk/debug/app-debug.apk`.

## Required Native Permissions & Resources
- `SCHEDULE_EXACT_ALARM` / `USE_EXACT_ALARM` (offline exact medicine alarms)
- `USE_FULL_SCREEN_INTENT` (locked-screen alarm notification with fallback to tappable notification)
- `RECEIVE_BOOT_COMPLETED` (re-register future alarms from local schedule snapshot on reboot)
- `POST_NOTIFICATIONS` (Android 13+)
- `CAMERA` (opened ONLY after explicit OK tap on current reminder, never on alarm ring)
- `RECORD_AUDIO` (Boliye voice button)
- Bundled offline audio: `res/raw/dawai_reminder_hi.wav` — *"अम्मा, दवाई ले लो, टाइम हो गया है।"*

## Real-Device Test Matrix (record before final demo)
| Device / OS | Locked offline alarm + Hindi voice | Survives reboot & Doze | Camera stays off until OK | Battery/Autostart note |
| :--- | :--- | :--- | :--- | :--- |
| Xiaomi / MIUI (Android 12/13) | Pending | Pending | Pending | Enable Autostart + No Restrictions |
| Samsung / OneUI (Android 13/14) | Pending | Pending | Pending | Add to Never Sleeping Apps |
| Oppo / ColorOS (Android 13/14) | Pending | Pending | Pending | Allow background activity |

## Known Device Limitations (R-6.5b)
Alarm audibility depends on phone power, DND settings, alarm volume, and proximity. The server-side Care Engine watchdog continues missed-dose escalation even when the phone is off or unreachable.
