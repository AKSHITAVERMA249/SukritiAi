# Sukriti Saathi Android test build

The APK uses a Java WebView with local assets, Android AlarmManager and a foreground audio service. It requires Android 8+ and a current Android System WebView. Use fictional demo records only.

## Phone rehearsal

1. Open Sukriti Saathi and tap **Enable alarms**. Allow notifications, then tap again if needed to allow **Alarms & reminders**. Raise the alarm volume.
2. Under **Test alarm settings**, use **Daily medicine setup** for recurring times in India, or enter a printed name and strength and set a 30-second test. Lock the phone. The alarm should play the bundled Hindi clip with a notification.
3. Tap **OK**, unlock and grant camera access. If setup is saved, enable camera and face consent there first. With consent, enroll one face in even light, follow the turn prompt, then tap **Verify face** separately. **Delete face** removes the local template.
4. Tap **Scan medicine**, frame a single English label with name and strength, then tap **Scan label**. Check a wrong strength in a separate test. Treat unclear results as needing review. The scanner cannot identify loose pills, count tablets or verify swallowing. Intake is recorded separately.
5. Use **Share with guardian** then **Share demo room**. Open that link on another device and choose Guardian. Keep both clients online. Anyone with the link can control the room. Only check outcomes are shared by the camera flow.

## Build from the repository root

Use a JDK with javac, Android SDK 35 and build-tools 35. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY for optional shared rooms. Never bundle a privileged key.

```bash
pnpm install --frozen-lockfile
VITE_AGENTS_BASE_URL=https://sukritiai.vercel.app/api pnpm --filter @smriti/web build
export ANDROID_JAR="$ANDROID_HOME/platforms/android-35/android.jar"
export BUILD_TOOLS="$ANDROID_HOME/build-tools/35.0.0"
export TEST_KEY="$HOME/sukriti-test.keystore"
bash apps/web/android/build-test.sh
```

The script creates a debug key and verifies apps/web/android/app/build/Sukriti-Saathi-test.apk. Keep this key local. Use release signing for distribution.

The build copies face-api and Tesseract runtime assets and licenses from installed dependencies. English OCR data comes from [Tesseract tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast/blob/main/eng.traineddata) under Apache 2.0. Camera frames are processed locally. The browser stores a face descriptor encrypted with a local key in IndexedDB. The head-turn challenge is a demo check with no certified spoof protection.

## Real-Device Test Matrix (record before final demo)
| Device / OS | Locked offline alarm + Hindi voice | Survives reboot & Doze | Camera stays off until OK | Battery/Autostart note |
| :--- | :--- | :--- | :--- | :--- |
| Xiaomi / MIUI (Android 12/13) | Pending | Pending | Pending | Enable Autostart + No Restrictions |
| Samsung / OneUI (Android 13/14) | Pending | Pending | Pending | Add to Never Sleeping Apps |
| Oppo / ColorOS (Android 13/14) | Pending | Pending | Pending | Allow background activity |

## Limits

A phone that is off, force-stopped, muted or out of earshot cannot reliably alert the elder. Test Do Not Disturb and vendor battery restrictions on the actual handset. Reopen after force-stop. Daily schedules are restored after reboot and unlock. Guardian demo events depend on an active client and connectivity. The demo does not guarantee remote escalation while the app is closed.
