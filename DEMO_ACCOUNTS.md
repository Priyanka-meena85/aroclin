# Local demo accounts

Start the app with `npm run demo`. This starts the local server with demo authentication enabled. Demo authentication is also guarded in the server and is rejected whenever `VERCEL` is set.

Use `http://localhost:3000` and open **Portals** to sign in:

| Role | Login | Password / code |
| --- | --- | --- |
| Patient | `demo.patient@carewell.test` | `123456` email OTP |
| Doctor | `demo.doctor` | `DemoDoctor!2026` |
| Receptionist | `demo.reception` | `DemoDesk!2026` |
| Admin | `demo.admin` | `DemoAdmin!2026` |

The demo doctor opens the Dr. Ananya Rao profile. The demo email and OTP are accepted only by the local demo server; other email addresses require configured Resend delivery. These credentials are for local previews only. Do not enable demo authentication on a public or production server.
