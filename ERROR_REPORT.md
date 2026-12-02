# aroclin clinic app — Test & Error Report

Date: 2026-12-02 · Branch: `main` (uncommitted: password-reset work in `src/server/routes/auth.js`, `notifications.js`, `api.js`, `js/core.js`, `auth.js`)

## 1. What was run

| Check | Result |
|---|---|
| `npm run check` (syntax, 48 JS files) | PASS |
| `npm test` (38 tests) | PASS 38 / FAIL 0 |
| Live server on scratch DB copy (real HTTP probes, ~25 scenarios) | 14 defects confirmed |
| Manual code review of `src/server/**` | further defects listed below (not live-tested) |

The existing tests pass, but none of them cover the defects below: booking validation, reschedule/cancel logic, the new password-reset token, rate limiting behind a proxy, or request-body parsing.
Probes ran against a copy of the DB (`CLINIC_DB_FILE`) — your `clinic_db.json` was not touched. The browser UI was not exercised (no frontend tests exist); frontend `innerHTML` usage (~100 sites) was only spot-checked.

---

## 2. Confirmed defects (reproduced live)

### HIGH

**H1. Password-reset link lives 24 h, not 15 min** — `src/server/security.js:createJwt`
`createJwt` does `{ ...payload, exp: Date.now() + 86400000 }`, so the `exp` is *always* overwritten with 24 h. The new `forgot-password` flow passes `exp: now + 15min` and the email says "expires in 15 minutes", but the token is valid for 1440 min (verified: 1440). Fix: `exp: payload.exp ?? Date.now() + 86400000`.

**H2. Double-booking: a cancelled slot can be revived over a new booking** — `routes/admin.js` (`/api/whatsapp/simulate-reply`)
Patient A cancels → Patient B books the freed slot → reply "1" on A's appointment sets `status = "confirmed"` with no slot re-check. Result: 2 confirmed appointments in the same doctor/date/slot (verified). Same missing check on reschedule of a cancelled appointment. Also, this "simulate" endpoint is live in production code and looks up by non-unique `patientPhone`.

**H3. Rate limiter keys on `req.socket.remoteAddress`, ignores `X-Forwarded-For`** — `routes/index.js`, `security.js`
On Vercel (the target in `vercel.json`) every client appears as the proxy's address, so all users share the 80 req/min bucket and one burst triggers a 5-minute lockout for everyone behind it. Locally, 90 requests with distinct `X-Forwarded-For` values still got 24× HTTP 429. The limiter is also in-memory per instance, so on serverless it is not a real brute-force defence either. Login limits are keyed per `ip:email`, with the same flaw.

**H4. Anonymous staff signup when `DEMO_AUTH_ENABLED=true`** — `routes/auth.js` (`/api/auth/staff/signup`)
With demo mode on (it is `true` in your `.env`), anyone can create a **receptionist or doctor** account with no invite code (verified: 201). Receptionists can view/cancel/reschedule appointments, upload reports for any patient and shift queues. Safe only if demo mode is never enabled on a deployment holding real patient data; there is also no guard besides an env flag. `/api/public-config` additionally publishes all four demo passwords (including admin) when the flag is on.

**H5. Misleading security claims** — `routes/public.js`, `security.js`
`GET /api/security/audit` is unauthenticated and hard-codes `score: 100, status: ALL_PASSED` (verified). `server.js` logs "ALL 20 CHECKPOINTS ACTIVE", and `security.js` documents "Cryptographic anti-CSRF token verification … and SameSite=Strict cookies". In reality CSRF tokens are issued (`/api/csrf-token`) but **never verified** anywhere, and the cookie is `SameSite=Lax`. In a healthcare app, claiming HIPAA compliance with a canned endpoint is a liability. Remove or make it real.

### MEDIUM

**M1. No input validation on booking** — `routes/appointments.js`
Accepted with HTTP 201 (verified): date `1999-01-01` (past), slot `"99:99 banana"` (not one of the real slots), `patientName` of 5,000 chars containing `<script>` tags, `patientPhone: "not-a-phone"`, `age: "abc"`. Slots aren't checked against `standardSlots`, nor the doctor's working days/timing. Unbounded strings bloat the single JSON blob that is rewritten on every save, and unsanitised names feed ~100 `innerHTML` sites in the portals (CSP allows `'unsafe-inline'`, so there is little second line of defence). Signup also stores `name` containing `<img onerror>` verbatim (verified) — safe only if every render path escapes.

**M2. Reschedule accepts empty input** — `routes/appointments.js`
`POST …/reschedule` with `{}` returns 200 "rescheduled to undefined at undefined" and sets `date`/`slot` to `undefined` (verified), corrupting the appointment. No doctor-leave, valid-slot, or token handling either.

**M3. Duplicate queue token numbers after reschedule** — `routes/appointments.js`
`tokenNo` is assigned once from the day's count and never reassigned. Rescheduling onto a date with an existing appointment produced two appointments both with token 1 (verified). The live queue/TV display will show the same token twice.

**M4. Staff-login error leaks Node internals** — `routes/auth.js` (admin login)
Registered admin account + password omitted → HTTP 400 with `The "password" argument must be of type string or an instance of ArrayBuffer…` (verified). `verifyPassword` is called with the raw (non-stringified) value. The other staff logins stringify it; admin does not.

**M5. Multi-byte characters corrupted across network chunks** — `src/server/http.js:parseJsonBody`
`body += chunk` decodes each Buffer separately, so a UTF-8 character (Hindi/Marathi names, `é`, emoji) split between two TCP chunks becomes `U+FFFD` (verified: stored comment began with `��`). This is a real risk for an India-facing app with Devanagari names and large report uploads. Fix: collect Buffers and decode once (or `req.setEncoding("utf8")`).

**M6. Oversized body returns 400 instead of 413 and keeps reading** — `http.js`
3 MB body → 400 "Payload too large" (verified); the request stream is not destroyed after exceeding the limit. Also the limit measures characters, not bytes.

**M7. Report uploads cannot work on Vercel** — `routes/clinical.js`, `config.js`
Upload limit is 15 MB (22 MB JSON), but Vercel serverless request bodies are capped at ~4.5 MB. Files are written to `/tmp/carewell-reports`, which is per-instance and ephemeral, so even small uploads 404 later ("Report file not found") even though the report metadata is now durable in Postgres. Needs object storage (S3/Supabase/Vercel Blob).

**M8. Tokens cannot be revoked** — `routes/auth.js`, `http.js`
`/api/auth/logout` only clears the cookie; the Bearer token stays valid for 24 h (verified: `/api/auth/session` still 200 after logout). Deactivating a staff account (`active:false`) also doesn't affect already-issued tokens. Prescriptions/PHI access remains until expiry.

**M9. Admin dashboard figures are wrong** — `routes/admin.js`
`todayRevenue` is the all-time sum of every confirmed appointment (verified: 2,600 with 4 appointments across several dates); `monthlyRevenue` = that × 26 (67,600); per-doctor `revenue` = count × list fee ignoring `paymentStatus`. These are shown to the clinic owner as financial data.

**M10. New forgot-password endpoint leaks account existence and is untested** — `routes/auth.js` (uncommitted)
(code review) For an existing account the handler awaits the Resend call (slower response; returns 502 if it fails) while unknown emails get an instant 200 — a timing/status oracle. The 503-not-configured check also precedes the lookup. No tests cover reset (token reuse, expired token, wrong purpose, changed password). The consumed-token `Set` is per instance; reuse protection relies solely on the `pwSig` check, which is adequate but worth a test. `sendPasswordResetEmail` HTML-escapes only `"` in the URL.

### LOW

- **L1.** Doctor "on leave" error shows `Dr. Dr. Ananya Rao…` — `appointments.js` prefixes "Dr. " to names that already contain it (verified). Leave is a global toggle, not date-based, and the toggle message wording is confusing ("leave status set to Active (Slots Closed)").
- **L2.** Prescription creation: `medicines`/`labTests` accepted as any type (`"notarray"` stored, verified); `patientName` is client-supplied and not checked against the patient record (spoofed name stored, verified); ID is `rx-${Date.now()}` so two requests in the same millisecond collide (not reproduced; 3 concurrent were distinct). Use `generateUniqueId`.
- **L3.** `/api/auth/patient/signup` returns 409 for existing emails (account enumeration; login messages are uniform). PBKDF2 uses 100k iterations of SHA-512 (OWASP now suggests 210k) and `pbkdf2Sync` blocks the event loop during every login.
- **L4.** `/api/admin/queue/shift` moves an appointment to another doctor without checking that doctor's slot, leave status or tokens.
- **L5.** `/api/csrf-token` stores up to 5,000 tokens in memory and is never checked — dead code unless enforced.
- **L6.** CORS sets `Access-Control-Allow-Credentials: true` and falls back to `http://localhost:3000` as allowed origin for non-browser requests; CSP allows `'unsafe-inline'` scripts, and `connect-src` omits the Firestore/Resend hosts that may be needed.
- **L7.** `README.md` is 32 bytes — no setup docs. `.env` has no `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `CRON_SECRET` or `CLINIC_INVITE_CODE`, so env-based admin login, the scheduled-message cron (`/api/cron/process-messages` always 401) and staff invite signups are all non-functional until set.
- **L8.** Both `.env` and the Prisma setup reference Supabase/OpenAI variables the code never reads (unused config).
- **L9.** Line-ending warnings: changed files will convert LF→CRLF on commit (no `.gitattributes`).

---

## 2b. Browser / UI verification (added after follow-up)

Method: scratch server + built-in browser. Seeded `<img src=x onerror=…>` payloads into patient name, family member name/relation, appointment name/problem, prescription diagnosis/medicine/notes, enquiry, feedback; then loaded the patient, doctor, receptionist, admin portals and public site and checked whether the payload ran (`window.__xss` counter) or created DOM nodes.

**Result: output escaping is generally good.** Payloads rendered as inert text in all four portals and the homepage (0 injected elements, 0 executions). Real login via the UI worked for patient and doctor.

### X1 (HIGH, confirmed) — Stored XSS in patient portal report buttons
`patient.js:464` and `:467` build `onclick="window.CareWellPatient.explainReportAI('${escapeHtml(rep.name)}', '${escapeHtml(rep.note)}')"`. `escapeHtml` (`js/core.js:11`) escapes `& < > "` but **not `'`**, so a report name like `Blood');window.__xss2=1;//` breaks out of the JS string. Verified: uploaded such a report (doctor token), opened it as the patient, clicked "Explain" → attacker code ran (`window.__xss2 === 1`); the injected handler text was `explainReportAI('Blood');window.__xss2=1;//', …)`.
Who can exploit: anyone who can upload reports (doctor/receptionist/admin) — and with `DEMO_AUTH_ENABLED=true` anyone can self-register as staff (H4). Impact: runs in the victim patient's session; the Bearer token is kept in `localStorage` (`carewell_jwt_token`), so the HttpOnly cookie gives no protection, and the CSP allows inline scripts. Fix: escape `'` and `\` too, or stop using inline `onclick` (use `data-*` attributes + `addEventListener`).

### X2 (LOW, latent) — unescaped doctor initials
`admin.js:279` inserts `d.name.split(" ").map(n => n[0]).join("")` unescaped, and `patient.js:195` does the same for `member.name` (self-XSS only; that value displayed as text in testing). A doctor name like `< s v g / o n l o a d = … >` is accepted by staff signup (verified, 201) and its initials would form `<svg/onload=…>`. Not triggered today because the admin list is `slice(0, 4)` and new doctors are appended last — but any reorder/edit makes it live. Wrap in `escapeHtml`.

### X3 (MEDIUM) — PHI and bearer token in `localStorage`
After login the browser holds `carewell_jwt_token`, `carewell_patients_db`, `carewell_prescriptions`, `carewell_reports`, `carewell_appointments`, `carewell_visits`, `carewell_family_members` in `localStorage`. This is readable by any XSS (see X1) and by anyone using the same shared/clinic PC after the session. Confirm logout clears it.

### UI bugs / fake data shown to users (confirmed in browser)
- **U1.** Patient portal "Live appointment status" says *"Token #12 · … Approximately 30 minutes remaining. You may wait at home."* for a patient whose real token was **1**. `patient.js:214` falls back to a hard-coded `{ current: 8, yourToken: 12 }`. A patient could be told to wait at home when they are next.
- **U2.** Doctor portal shows hard-coded clinical/performance numbers: "Last 3 Visits BP trend 118 → 126 → 120" (`doctor.html:150`) and "Average consult time 7.5 mins" (`doctor.html:354`) for every patient/doctor.
- **U3.** Admin dashboard shows static analytics: "7-Day OPD Velocity +14% WoW", "Mon 68% load…", "No-show rate Industry: 15%", "Peak: Mon 9–10 AM · overbook by 1" are not computed from data.
- **U4.** Homepage claims "Currently serving token 8", "Rated 4.9 on Google (620+ reviews)", "Dr. Ananya Rao has a slot available today at 6:30 PM" — all static (and 6:30 PM is outside her listed 9–1 timing). Receptionist "Now serving Token 8" is the same default.
- **U5.** Patient "Wallet": `rechargeWallet()` (`patient.js:592`) adds ₹2,000 to a `localStorage` number per click and toasts "10% Off Active". No payment, no server, no discount logic — a fake money feature.
- **U6.** Public site doctor list comes from static `data.js`, not the API: a doctor created via staff signup does not appear on the homepage (verified), so such doctors cannot be booked from the UI.
- **U7.** The doctor page rendered its login form even though a valid session cookie existed (it needs its own client-side token flow) — a stale `localStorage` token vs cookie mismatch can strand users on the login screen.
- **U8.** Console error on every page: `An unknown error occurred when fetching the script.` Traced afterwards: it is the **service worker registration** (`navigator.serviceWorker.register('/sw.js')` in `pwa.js`) failing inside the in-app browser, even though `/sw.js` itself returns 200. Most likely a limitation of that embedded browser, not an app bug — not checked in a normal Chrome/Safari. (An earlier guess blaming a CDN script was wrong.) Tailwind is still loaded at runtime from `cdn.tailwindcss.com` (the console warns it is not for production).

---

## 2c. Mobile & tablet layout verification

Method: built-in browser emulating 375×812 (Android UA, touch) and 768×1024, scratch server. Checked horizontal overflow, clipped elements, tap-target size (<40 px), input font size (iOS zoom), bottom-nav overlap, plus screenshots, on: homepage, booking dialog (3-step), login, patient portal (logged in, via the real login form), doctor, receptionist, admin (all 12 sections), TV board.

**Good:** no page has horizontal scroll at 375 px; `viewport` meta present; login/booking/doctor Rx-pad inputs are 16 px (no iOS auto-zoom) and ≥44 px tall; fixed bottom nav bars (patient/doctor/admin/receptionist) don't cover content (body has 76 px bottom padding); wide admin tables scroll inside their own container; TV board and login fit cleanly; tablet (768) homepage has no overflow.

### M-1 (HIGH, confirmed) — Admin section tabs collapse on phones
`admin.js` tab buttons (Dashboard, Appointments, Patients Manager, Doctors Manager, Queue Controller, Follow-ups, Patient Feedback, Analytics, Payouts, Inventory, Shift Roster, Slot Control) render **28 px wide** each (`flex-shrink:1`, `padding 8px 14px`, `white-space:normal`) so their labels overlap into an unreadable smear (verified by screenshot and computed sizes). The bottom nav only offers Overview / Bookings / Payouts / + Walk-in, so on a phone most admin sections (Patients, Doctors, Queue, Follow-ups, Feedback, Analytics, Inventory, Roster, Slots) are effectively unreachable. Fix: `shrink-0 whitespace-nowrap` on the tab buttons inside the existing horizontal scroller.

### M-2 (MEDIUM) — Admin tables cramped on phones
Tables are 576 px wide inside 242–292 px cards (Analytics 242 px), so the user scrolls sideways inside a tiny box with only 3-4 columns visible; the "All Clinic Bookings" table showed only a header row at a glance. Consider card/stacked rows below 640 px.

### M-3 (MEDIUM) — Booking slots are not real (all viewports, found on mobile)
Choosing a doctor/date in the booking dialog makes **no request to `/api/doctors/:id/slots`** (verified in network log). Availability labels such as "Full" (12:00 PM) and "2 Slots Left" (11:30 AM) for Dr. Rao are generated client-side, and the slot list ignores the doctor's stated hours (Rao: Mon–Sat 9–1, yet evening slots 4:00–6:30 PM are offered). Patients can pick "Available" slots that the server would treat differently, and the server never validates slots (M1 above), so real double-bookings are possible.

### M-4 (HIGH, clinical safety) — Fake "verified" health data shown for new patients
Logged in as a brand-new demo patient with no records, the patient portal shows "Last Blood Pressure 120 / 80 mmHg — Normal Range", "Blood Group B+ — Verified Record", "Known Allergies: No Known Drug Allergy — Updated by Physician", "Systolic BP 128 → 120" and "Fasting Sugar 112 → 98 mg/dL" trends. None of this exists in the data. In a medical app, showing an unverified "No Known Drug Allergy / Verified Record" is dangerous. Also the doctor's Rx form pre-fills diagnosis "Viral Fever" and vitals BP "120/80 mmHg" as real values (not placeholders), and the server defaults missing vitals to 120/80 — easy to save unmeasured vitals by mistake.

### M-5 (LOW) — Header shows wrong role
With a receptionist session the public homepage header (tablet width) shows a "Open Your Doctor Workspace" link and the label "Dr. (Doctor)" with a Logout button. Role badge logic in `auth.js` treats non-patient staff as doctors.

### M-6 (LOW) — Other mobile observations
- ~23 interactive elements on the homepage are under 40 px (e.g. "Open Patient Portal →" 256×33, doctor-category links 343×18, "Find a doctor and book" 180×32, checkboxes 15×16, "+ BP" 40×44); admin tab pills 13–23 per section. Aim for ≥44×44.
- 40 text nodes use 10 px font (below the 11–12 px minimum for readability); min font is 10 px on patient/doctor/admin pages.
- Logged-out visitors on `/patient` still see the patient bottom nav (Visits / My Rx / Queue / + Book).
- Booking symptom pickers are confusing: the first dropdown's placeholder is "Fever / Cold?" but its options are "1–3 days (Fever / Cold)" and "Child fever".
- Public homepage still contains a sales-demo widget: "Preview with your clinic name — For example: Sharma Clinic" (visible to real patients at tablet width).
- TV board (`/tv`) polls `/api/queue-sync` only; the "#8 now serving", "Room 2 Cardiology #4" and "Est. wait ~12 min" are static defaults, while the receptionist's "Now serving Token 8" is also a default (see U1/U4).
- The doctor/patient portals only recognise the client-side token in `localStorage`, not the valid session cookie, so after a cookie login they show the login form again (U7).

---

## 2d. Firebase / Google sign-in verification

Method: real `.env` Firebase settings (with `DATABASE_URL` blanked and a scratch DB so nothing was written to your Postgres), read-only Firebase Admin calls, real browser click on "Continue with Google" at `http://localhost:3111`, direct HTTP calls to `/api/auth/firebase/session`. **I did not sign in with a Google account** — entering Google credentials is something you must do yourself.

**Verified working**
- Public Firebase web config is complete and well-formed (API key, App ID, `carewell-9ec02` project, auth domain); `/api/public-config` serves it; the login page shows no "missing env" notice.
- Firebase Admin credentials are valid (Auth API call returned `auth/user-not-found` for a dummy UID).
- Browser flow: button → "Opening Google sign-in…" → Firebase SDK (v10.14.1 from gstatic) loaded → the in-app browser blocked the popup, so the **redirect fallback** triggered → `carewell-9ec02.firebaseapp.com/__/auth/handler` → Google "Sign in to continue to carewell-9ec02.firebaseapp.com". This proves the Google provider is enabled and `localhost` is an authorised domain (no `operation-not-allowed` / `unauthorized-domain`).
- Server session exchange: garbage token → 401 with a generic message; missing token → 400; bad-token error handled without a 500. The 15 existing mocked tests for Google/password session exchange and OTP pass (account linking, unverified email refusal, UID takeover refusal).

**Not verifiable by me:** the actual post-login exchange with a real ID token, the redirect-return step (`completeGoogleRedirect`, `auth.js:1024`), the popup path in a normal browser, and your production domains (`clinic-demo-self-xi.vercel.app`, `arolin.vercel.app`) — each must be listed in Firebase Console → Authentication → Settings → Authorized domains, otherwise users get "Sign-in is not allowed on this website address yet". `127.0.0.1` is not authorised by default, so test on `localhost`, not `127.0.0.1`.

**Defects found**
- **F1 (HIGH, confirmed): Cloud Firestore API is disabled on project `carewell-9ec02`.** A Firestore read returned `7 PERMISSION_DENIED: Cloud Firestore API has not been used … or it is disabled`. Google sign-in still works only because `routes/auth.js` swallows this error (`isFirestoreUnavailableError`) and falls back to the local DB. Consequences: the Firestore uid↔email mapping that is meant to stop one account taking over another's email is **silently never written**, so that protection is not active; the Firestore-based OTP store (`firebase-otp.js`) cannot work. Either enable Firestore (Console → Firestore Database → Create) or remove the Firestore dependency and say so.
- **F2 (MEDIUM): the fallback hides real misconfiguration.** `isFirestoreUnavailableError` also matches `PERMISSION_DENIED` and `NOT_FOUND`, so wrong security rules or a wrong project in production degrade silently instead of failing loudly. Narrow it (e.g. only when Firestore is explicitly not configured) and log a warning.
- **F3 (LOW): orphan record on a failed mapping save.** In `/api/auth/firebase/session`, a new patient is pushed to `db.patients` before `saveFirebasePatientMapping`; if that save fails with a non-"unavailable" error the handler returns 409 without cleaning up, and the unsaved patient can be persisted by the next unrelated `saveDb()`. Push only after the mapping succeeds.
- **F4 (LOW): dead email-OTP code.** `sendEmailOtp`, `firebase-otp.js` (used only for `normalizeEmail`) and `EMAIL_OTP_SETUP.md` describe a flow that no route uses any more. Remove or document.
- **F5 (LOW): unpinned third-party script.** `login.html`, `patient.html` and four other pages loaded `https://unpkg.com/lucide@latest/...` — an unpinned CDN script on pages that hold login forms and PHI, which can change or be compromised without notice. (Earlier I also suggested this caused the console error in U8; that was wrong — see U8.)
- **F6 (LOW): popup is blocked in some environments** (in-app browsers, some mobile browsers), so most mobile users will go through the full-page redirect path, which is the least-tested part (no automated test covers `completeGoogleRedirect`).

---

### Status of F1–F6 (fixed in code, except the one console step for F1)

| # | Result |
|---|---|
| F1 | **Needs you:** enable Cloud Firestore for project `carewell-9ec02` (Firebase Console → Firestore Database → Create database / enable the API) — I cannot do this from code. In code, the server now logs a loud, rate-limited `FIRESTORE UNAVAILABLE … account-takeover link is NOT being enforced` warning whenever it falls back, and `FIREBASE_SETUP.md` documents the step. |
| F2 | **Fixed.** `isFirestoreUnavailableError` (`src/server/routes/auth.js`) now only treats these as "fallback OK": Cloud Firestore API disabled / no database, `UNAVAILABLE` (code 14), or Admin not configured. Plain `PERMISSION_DENIED` (rules/IAM) and `NOT_FOUND` now fail loudly (sign-in 401 + logged error). |
| F3 | **Fixed.** A new patient is added to the database only after the account link is saved; changes to an existing record (UID link, password wipe, name) are undone if the save fails; a concurrent creation of the same email is detected. Non-conflict save errors no longer return a misleading 409 (only the new `mapping/conflict` error does). |
| F4 | **Fixed.** Removed `firebase-otp.js`, `tests/firebase-otp.test.js`, `EMAIL_OTP_SETUP.md` and `sendEmailOtp`; `normalizeEmail` moved to `src/server/email.js`; replaced the doc with `FIREBASE_SETUP.md` (Firebase, authorised domains, Firestore, Resend for password reset). |
| F5 | **Fixed.** Pinned to `lucide@1.86.0` (exactly what `@latest` resolved to) and self-hosted at `js/vendor/lucide.min.js` (ISC licence header retained); all 6 HTML pages updated; added to the service-worker shell (cache bumped to `v21`). Verified in the browser: served 200 from the app, icons render. Not changed: `cdn.tailwindcss.com` and `unpkg.com/lenis@1.1.13` (already pinned) still load from CDNs. |
| F6 | **Fixed (tested).** New `tests/google-redirect.test.js` runs the real `api.js` against a fake Firebase SDK: popup success, popup-blocked → redirect fallback, returning from the redirect (exchange happens once, flag cleared, reload does not replay), no pending redirect, no user returned, rejected exchange signs out, friendly error messages. |

Test suite after changes: 41 tests, all passing (`npm test`); `npm run check` passes. Net test count changed because the 9 OTP tests were removed with the dead code and 12 new tests were added. A real end-to-end Google sign-in is still untested (needs a real account).

---

## 3. Recommended fix order

1. **H1** (one-line fix, blocks safe release of the reset feature), then add reset-flow tests.
2. **H2 / M1 / M2 / M3** — central booking validation (valid slot ∈ doctor's slots, future date, string length limits, phone/age format) and a shared "slot is free" check used by book, reschedule, simulate-reply and queue-shift.
3. **H3** — derive client IP from `x-forwarded-for` (first hop on Vercel) and move rate-limit state to Postgres/Redis for real protection.
4. **H4 / H5** — ensure `DEMO_AUTH_ENABLED` is off for real data; delete the fake audit endpoint; enforce or remove CSRF.
5. **M5 / M6 / M4** — small `http.js` and admin-login fixes.
6. **M7** (object storage for reports), **M8** (token version/`jti` check against account state), **M9** (real revenue from `paymentStatus`).

## 4. Not verified
- A completed Google sign-in with a real account (see 2d), Razorpay, WhatsApp, Resend, and real PostgreSQL (tests use an in-memory store; DB-outage test passes). Mobile was emulated in the in-app browser (Chromium, 375×812 and 768×1024) — not tested on real iOS Safari/Android devices, landscape orientation, or very small phones (320 px). Not every admin sub-form/modal (e.g. Add Doctor, Walk-in) was opened on mobile.
- Vercel-specific behaviour (limits above are from documented platform limits, not measured).
