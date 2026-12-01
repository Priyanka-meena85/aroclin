# Email-only patient OTP sign-in

Patient sign-in and appointment verification now use email OTP only. The mobile number collected during booking is used for clinic contact and WhatsApp notifications; it is not a login factor.

## Enable real email delivery

1. In Resend, add and verify the clinic's sending domain. Use the DNS records shown by Resend.
2. Create a sending-only API key.
3. Add these values to the local `.env` file and to the production host's environment settings:

   ```env
   RESEND_API_KEY=re_your_key
   EMAIL_FROM=CareWell Clinic <login@your-verified-domain.com>
   ```

4. The current `.env` contains Supabase configuration. Run [`supabase/migrations/202612010001_email_otp_challenges.sql`](supabase/migrations/202612010001_email_otp_challenges.sql) in the Supabase SQL Editor before requesting a code. This creates persistent, hashed OTP challenge storage and an atomic one-time verification function.
5. Restart the local server, or redeploy after adding the production environment variables.

OTP codes are six digits, expire after 10 minutes, are stored as hashes, and are limited to five verification attempts. The local demo email and code remain documented in [`DEMO_ACCOUNTS.md`](DEMO_ACCOUNTS.md); they work only with `npm run demo`.

Legacy patient records without an email address are not automatically linked to a newly verified email account. Add and verify the patient's email on the correct patient record before expecting that account to show existing history. Do not link old records based only on an unverified phone number.
