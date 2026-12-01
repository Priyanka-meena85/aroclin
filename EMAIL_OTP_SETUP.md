# Firebase and Resend patient email OTP

Patient sign-in and appointment verification use a six-digit code delivered by Resend. The backend stores only a salted OTP hash in Firestore, consumes it transactionally, and exchanges Firebase Authentication credentials for the existing CareWell patient JWT session. Staff authentication and clinic data remain on their existing application paths.

## Firebase project setup

1. Create or select a Firebase project.
2. Enable Firebase Authentication and create a Cloud Firestore database.
3. Register a Firebase Web App in Project settings. Record its Web API key, Auth domain, project ID, and App ID. These web configuration values are public; they are not Admin credentials.
4. Create a Firebase service account for the backend. Store its project ID, service-account email, and private key in server environment variables. Never put Admin credentials in browser code or commit them.
5. Set Firestore security rules to deny direct client access to the server-managed collections. The Admin SDK accesses Firestore using server credentials and bypasses client rules. For example:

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

The backend uses `emailOtpChallenges` for hashed one-time codes, `firebasePatientMappings` for an opaque email-to-UID link, and `patientProfiles` for a small Firebase UID/profile mapping. Existing clinic and medical records remain in their current store and are not overwritten or migrated by OTP login.

## Resend setup

1. Verify the clinic's sending domain with Resend and publish the DNS records Resend provides.
2. Create a sending-only Resend API key.
3. Use a `EMAIL_FROM` address on that verified domain, such as `CareWell Clinic <login@your-domain.com>`.

## Environment variables

Set these locally and in the production deployment environment:

```env
FIREBASE_PROJECT_ID=your-firebase-project-id
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-...@your-firebase-project-id.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# Firebase Web App config (public values)
FIREBASE_API_KEY=your-web-api-key
FIREBASE_AUTH_DOMAIN=your-firebase-project-id.firebaseapp.com
FIREBASE_APP_ID=1:...:web:...

RESEND_API_KEY=re_your_sending_key
EMAIL_FROM=CareWell Clinic <login@your-verified-domain.com>
JWT_SECRET=use-a-long-random-secret
```

`FIREBASE_PRIVATE_KEY` can be a single environment-variable value with literal `\n` sequences between PEM lines. The local `.env` loader also accepts a quoted service-account JSON value for this variable and extracts its private key. Firebase Admin credentials must only exist in server environments. The API key, auth domain, and App ID are Firebase Web App configuration and are returned by the public-config endpoint for the browser SDK; they are not private keys.

The example template is [`.env.example`](./.env.example). Do not copy real values into that file or commit `.env`.

## Local test

1. Configure the variables above in `.env`.
2. Start the regular server with `npm start` (not `npm run demo`).
3. Open the public site or patient portal and request a code using an email address you can access.
4. Verify the code. The browser signs into Firebase with the custom token, obtains a Firebase ID token, and exchanges that token for the existing CareWell patient session.
5. Confirm the patient can open their portal, view records already linked to that email, and log out.

The demo email/code only exercises the isolated local demo path. It does not test Firebase or real Resend delivery.

## Production deployment on Vercel

1. Add the server-side Firebase Admin variables, `RESEND_API_KEY`, `EMAIL_FROM`, and a strong `JWT_SECRET` under Vercel **Project → Settings → Environment Variables** for the relevant environments.
2. Add `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, and `FIREBASE_APP_ID` as public Firebase Web App configuration values.
3. Ensure the Firebase Authentication authorized domains include the production CareWell domain.
4. Verify that Firestore is enabled and the production Firestore rules deny unauthenticated client access.
5. Ensure the Resend sender domain is verified and the sender address exactly matches that domain.
6. Redeploy after updating environment variables. Vercel uses `api/index.js`; `vercel.json` includes the server-side OTP module in the function bundle.
7. Test a real email sign-in on the deployed site. Check Vercel function logs for service error codes only; OTP values and private credentials must never be logged.

There is no Supabase OTP migration to run. The old Supabase-only OTP migration was removed once the server no longer referenced it. This change does not move clinic appointments or medical records into Firestore.

## OTP and account safeguards

- Codes are cryptographically generated six-digit values, hashed with a per-challenge random salt, and never stored or returned in plaintext.
- Challenges expire after 10 minutes and are consumed in a Firestore transaction.
- Five incorrect attempts invalidate a challenge; successful codes cannot be replayed.
- Firestore enforces a 60-second resend cooldown and at most five sends per email in an hour, including across Vercel instances.
- Firestore document IDs for email challenges and mappings are HMAC-derived, not raw email addresses.
- Patient email is trimmed and lowercased before challenge, auth, and mapping operations.
- Firebase custom tokens and ID tokens are used only for the patient sign-in exchange. The backend verifies the Firebase ID token and patient claim before issuing the existing CareWell JWT.
- Patient OTP cannot provision doctor, receptionist, or administrator access.
- Patient profile mapping is stored separately from medical data. Existing patient records are matched by normalized email and are not replaced.

## Verification checklist

| Scenario | Expected result |
| --- | --- |
| Request OTP | Resend delivers code; response contains no OTP |
| Correct OTP | Code is consumed, Firebase session is established, CareWell patient session is issued |
| Incorrect OTP | Rejected; attempt count is updated transactionally |
| Expired OTP | Rejected and invalidated |
| Five failed attempts | Fifth attempt locks/consumes challenge; further use fails |
| OTP replay | Rejected after first successful verification |
| Resend inside 60 seconds | Rejected with cooldown response |
| More than five sends in an hour | Rejected by the Firestore-backed send limit |
| Existing Firebase user | Existing UID is reused and linked to the matched patient record |
| New Firebase user | Patient Firebase Auth user is created after OTP verification |
| Existing patient record | Matching email links UID to the record without replacing medical data |
| Logout | CareWell JWT/session and browser Firebase Auth session are cleared |
| Session validation | Firebase ID token is verified before a CareWell patient JWT is issued |

Automated unit tests for Firestore transaction behavior run with `npm test`. A full delivery test requires configured Firebase and Resend services.
