# Firebase (Google sign-in) and Resend (password-reset email) setup

Patients sign in with **Google** (Firebase Authentication) or with **email + password** (handled by this server). The browser signs in with Firebase, then exchanges the Firebase ID token at `POST /api/auth/firebase/session` for the normal aroclin patient session. Staff logins and clinic data do not use Firebase.

> The old email one-time-code (OTP) sign-in was removed: no route used it. Resend is now used only for password-reset emails.

## Firebase project

1. Create or select a Firebase project.
2. **Authentication → Sign-in method:** enable **Google**.
3. **Authentication → Settings → Authorized domains:** add every domain the site runs on (for example `clinic-demo-self-xi.vercel.app`, `arolin.vercel.app`, your custom domain). `localhost` is allowed by default; **`127.0.0.1` is not** — test on `http://localhost:3000`. A missing domain shows "Sign-in is not allowed on this website address yet."
4. **Firestore Database → Create database.** The server stores a small email-to-UID link in Firestore (`firebasePatientMappings`, `patientProfiles`) so one Google account cannot take over another account's email. If the Cloud Firestore API is disabled or no database exists, Google sign-in still works but this protection is **not active**, and the server logs a loud `FIRESTORE UNAVAILABLE` warning. Fix it by enabling the API (the warning contains the link) and creating the database.
5. Firestore security rules — deny all direct client access (the Admin SDK bypasses rules):

   ```text
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /{document=**} {
         allow read, write: if false;
       }
     }
   }
   ```
6. **Project settings → General → Your apps:** register a Web app and note the API key, auth domain, project ID and App ID. These web values are public.
7. **Project settings → Service accounts:** generate a private key for the backend. Never put it in browser code or commit it.

## Environment variables

```env
# Server-only Firebase Admin credentials
FIREBASE_PROJECT_ID=your-firebase-project-id
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-...@your-firebase-project-id.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# Firebase Web App config (public values, served by /api/public-config)
FIREBASE_API_KEY=your-web-api-key
FIREBASE_AUTH_DOMAIN=your-firebase-project-id.firebaseapp.com
FIREBASE_APP_ID=1:...:web:...

# Password-reset email (Resend)
RESEND_API_KEY=re_your_sending_key
EMAIL_FROM=aroclin <login@your-verified-domain.com>

JWT_SECRET=use-a-long-random-secret
```

`FIREBASE_PRIVATE_KEY` may contain literal `\n` sequences, or be the whole service-account JSON. See [`.env.example`](./.env.example). Never commit `.env`.

## Resend

1. Verify the sending domain in Resend and publish its DNS records.
2. Create a sending-only API key.
3. Use an `EMAIL_FROM` address on that verified domain.

## Checking it works

- `npm test` covers the Google/password session exchange, account linking, unverified-email refusal, UID take-over refusal, the Firestore-unavailable fallback, and the full-page Google redirect path.
- Manual: open `http://localhost:3000/login?role=patient`, press **Continue with Google**, sign in with a test account, and confirm the patient portal opens. If the popup is blocked (some in-app/mobile browsers) the page falls back to a full-page redirect and finishes the sign-in when it returns.
- On Vercel: set the variables above, make sure the production domain is in Authorized domains, redeploy, then repeat the manual test. Check function logs for `FIRESTORE UNAVAILABLE` warnings.
