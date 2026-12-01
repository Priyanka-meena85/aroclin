# Scheduled WhatsApp messages

Vercel Hobby does not allow a cron job to run every minute. The Vercel Cron
entry has therefore been removed so deployments can build on Hobby. Configure
a free external scheduler to call the existing protected endpoint instead.

## Configure the scheduler

1. In Vercel, add a strong, random `CRON_SECRET` to the **Production**
   environment. Keep it private and redeploy after adding it.
2. Confirm the WhatsApp Business API environment variables are set in Vercel:
   `WHATSAPP_ACCESS_TOKEN` (or `WHATSAPP_API_TOKEN`),
   `WHATSAPP_PHONE_NUMBER_ID`, and `WHATSAPP_TEMPLATE_NAME`.
3. Create a free job at [cron-job.org](https://cron-job.org/):
   - URL: `https://<your-production-domain>/api/cron/process-messages`
   - Method: `GET`
   - Schedule: every minute
   - HTTP header: `Authorization: Bearer <the-same-CRON_SECRET>`
4. Run the job once manually. A successful request returns HTTP 200. HTTP 401
   means the authorization header does not match `CRON_SECRET`; HTTP 503 means
   the WhatsApp Business API environment variables are missing.
5. Confirm the job is enabled and review its recent execution history.

Do not put the secret in the URL, commit it to the repository, or expose it in
frontend configuration. The endpoint checks for due messages on every call and
retries failed sends. External schedulers can occasionally run late, so delivery
is not guaranteed at an exact minute.
