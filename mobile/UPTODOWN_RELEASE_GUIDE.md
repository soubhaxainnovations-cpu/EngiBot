# EngiBot — Uptodown Release Guide

Uptodown Developers Console (`https://developers.uptodown.com`) accepts free distribution of signed **Android `.apk`** files without Google Play registration fees.

## 1. Prerequisites Ready in This Repository
- **Package ID:** `com.engibot.app` ([app.json](./app.json))
- **Version:** `1.0.0` / `versionCode: 1`
- **App Icon:** `./assets/icon.png` (`1024x1024` PNG — exceeds Uptodown's `256x256+` requirement)
- **Splash Icon:** `./assets/splash-icon.png` (`1024x1024` PNG)
- **Adaptive Android Icons:** `./assets/android-icon-foreground.png`, `./assets/android-icon-background.png`, `./assets/android-icon-monochrome.png`
- **APK Build Profile (`uptodown`):** Configured in [eas.json](./eas.json) with `"buildType": "apk"` (signed release `.apk`, not Play Store `.aab`)
- **Backend Production URL:** `https://engibot-n8e6.onrender.com`
- **Privacy Policy Route:** `https://engibot-n8e6.onrender.com/privacy` (served by [backend/main.py](../backend/main.py))

## 2. Build the Signed Release `.apk` (No Android Studio Needed)

Run these commands inside `mobile/`:

```bash
cd mobile
npx eas-cli@latest login
npx eas-cli@latest init
npm run build:uptodown
```

Wait for EAS Cloud Build to finish (~10–15 minutes on free Expo tier). Once complete, EAS gives you a direct download link for the signed **`engibot-1.0.0.apk`**.

> Important: Keep your EAS-managed Android Keystore backed up (`npx eas-cli@latest credentials`) so all future `.apk` updates uploaded to Uptodown carry the same signing signature.

## 3. Test the `.apk` on a Real Android Phone Before Uploading
Install the downloaded `.apk` on an Android device and verify:
- Email OTP / Password / 1-Tap Demo Sign-In succeeds against `https://engibot-n8e6.onrender.com`
- Chat answers render formatted tables, math, and code blocks cleanly
- Calculators (Civil, EEE, ECE, CSE, Mech, Unit Converter), Exam Prep, and CAD Studio return results
- Dark & Light theme switching and conversation drawer sessions work smoothly
- Capture **3 to 5 crisp screenshots** (Auth screen, Chat Markdown/Math answer, Calculators result card, Exam Prep) for the Uptodown listing.

## 4. Uptodown Developer Console Listing Details

Upload the signed `.apk` at `https://developers.uptodown.com` and fill in:
- **App Name:** EngiBot — Engineering AI & Calculators
- **Package Name:** `com.engibot.app`
- **Category:** Education (or Productivity)
- **Short Description:**
  AI engineering tutor and deterministic calculation suite for CSE, Civil, ECE, EEE, and Mechanical Engineering.
- **Full Description:**
  EngiBot is an engineering study and field reference companion built for university students and practicing engineers.

  Key Features:
  - Branch-Focused AI Assistant (CSE, Civil, ECE, EEE, Mechanical, General Engineering)
  - Student (Learn) Mode & Field Engineer (Work) Mode
  - Deterministic Python Engineering Calculators (Beam Bending IS 456, 3-Phase/1-Phase Cable Sizing IS 7098, Series/Parallel RLC & DC Ohm's Law, Sorting Algorithm Trace & Big-O, Axial Stress & Factor of Safety ASME, Engineering Unit Converter)
  - University Exam Prep Suite (PYQ generator, 5-question MCQ practice quizzes, formula flashcards)
  - AI CAD & Technical Schematic Studio
  - Multi-language support (English, Hindi, Odia, Telugu), Dark/Light themes, and conversation history sync
- **Privacy Policy URL:** `https://engibot-n8e6.onrender.com/privacy`
- **Icon:** Upload `mobile/assets/icon.png` (`1024x1024`)
- **Screenshots:** Upload the 3–5 real app screenshots captured in Step 3.
