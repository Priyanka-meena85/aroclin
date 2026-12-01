# Local demo accounts

Start the app with `npm run demo`. This starts the local server with demo authentication enabled.

Use `http://localhost:3000` and open **Portals** to sign in locally:

| Role | Login | Password / code |
| --- | --- | --- |
| Patient | `demo.patient@carewell.test` | `123456` email OTP |
| Doctor | `demo.doctor` | `DemoDoctor!2026` |
| Receptionist | `demo.reception` | `DemoDesk!2026` |
| Admin | `demo.admin` | `DemoAdmin!2026` |

The demo doctor opens the Dr. Ananya Rao profile. The demo email and OTP are accepted by the demo server; other email addresses require configured Resend delivery.

## Share a hosted demo with Vercel

Hosted demo access is restricted to a dedicated Vercel Preview deployment from a Git branch named `demo`. Production deployments never accept these demo accounts.

1. Create a `demo` branch containing only synthetic demo data. Do not put real patient data or production credentials in it.
2. In Vercel **Project → Settings → Environment Variables**, set `DEMO_AUTH_ENABLED=true` for **Preview** only. Do not enable it for Production.
3. Configure a strong `JWT_SECRET` for Preview. Prefer a Preview-only value different from Production; demo-preview JWTs are additionally isolated from production tokens.
4. Push the `demo` branch and wait for its Vercel Preview deployment. Share that Preview URL with the recipient and provide the demo login from the table above.
5. Keep real Firebase, email, and other production credentials scoped to Production. The demo branch starts from the app's synthetic data and uses temporary `/tmp` storage; changes can reset or differ between function instances. It is for walkthroughs, not real clinic operations.

The server enables hosted demo authentication only when all three conditions match: Vercel Preview environment, branch name `demo`, and `DEMO_AUTH_ENABLED=true`. Normal Preview branches and Production remain blocked.
