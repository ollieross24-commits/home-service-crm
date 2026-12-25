# Deploying to Supabase + Vercel

Everything below can be done from a phone. The database tables are created
automatically on every Vercel deploy (`vercel-build` runs `scripts/migrate.ts`
before `next build`).

## Quickest route: Vercel's Supabase integration

If Supabase is connected to the Vercel project (Vercel → Storage / Integrations), it adds
`POSTGRES_PASSWORD`, `POSTGRES_POOLER_HOST`, `SUPABASE_PROJECT_REF` and friends. The app builds
its connection strings from those (`src/server/db/urls.ts`), so only four settings are added by hand:

| Name | Value |
|---|---|
| `APP_DB_PASSWORD` | A made-up password for the app's restricted database login (letters and numbers). |
| `BETTER_AUTH_SECRET` | A long random string. |
| `CRON_SECRET` | A long random string. |
| `DATA_ENCRYPTION_KEY` | 32 random bytes, base64. |

`vercel.json` runs the functions in `pdx1` (Oregon), next to a Supabase project in us-west-2.
Change both together if the database moves.

## Manual route

### 1. Supabase

1. Create a project (Canada region if offered). Keep the database password.
   If it has symbols like `@ : / ? #`, reset it to letters and numbers only;
   otherwise it has to be URL-encoded in the connection strings.
2. Tap **Connect** at the top of the project and copy the **Session pooler** string. It looks like
   `postgresql://postgres.<ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres`.

Optional but recommended: Project Settings → Data API → turn the Data API off.
The app never uses it, and the deploy step already removes its table access.

### 2. Vercel

Import the GitHub repository (Add New → Project). Before pressing Deploy, open
**Environment Variables** and add:

| Name | Value |
|---|---|
| `DATABASE_URL` | The Session pooler string with your database password filled in. |
| `APP_DATABASE_URL` | The same string with three changes: `postgres.<ref>` becomes `crm_app.<ref>`, the password becomes a new one you make up (letters and numbers), and `:5432` becomes `:6543`. |
| `BETTER_AUTH_SECRET` | A long random string. |
| `CRON_SECRET` | A long random string. |
| `DATA_ENCRYPTION_KEY` | 32 random bytes, base64 (`openssl rand -base64 32`). |

The deploy sets the `crm_app` password from `APP_DATABASE_URL`, so the made-up
password is all it needs. `APP_URL` and `BETTER_AUTH_URL` are filled in from the
Vercel address automatically; set them only when you add an address of your own (see below).

Leave Stripe, Quo, Resend and S3 settings out for testing. Those features stay
simulated, and uploaded files are kept only temporarily (see KNOWN_ISSUES).

### 3. First sign-in

Open the Vercel address and create an account. The first business made on a new
database belongs to the platform owner and never pays.

## Your own web address for landing pages

Outbound's public pages can live on an address like `go.yourbusiness.com`, while Squall stays where it is.

1. In Vercel, open the project, then Settings, Environment Variables. Add `APP_URL` for Production with Squall's
   current address as its value, for example `https://your-project.vercel.app`, and deploy again. Skip this and Squall
   itself moves: without `APP_URL` it uses the project's shortest address, which is the one you're about to add.
2. In Squall, open Outbound, Pages and forms, Your web address. Write the address down.
3. In Vercel, open Settings, Domains, and add the same address. Don't let it redirect.
4. Add the record Vercel shows where the domain is managed.
5. Back in Squall, press "Check it now".

Use a part of the domain (`go.`, `book.`) when there's already a website on the domain itself. To stop, remove the
address in Squall and in Vercel. An address that's only left in Vercel opens Squall's sign-in page.

## Notes

- The free Vercel plan only allows daily scheduled jobs, so `vercel.json` runs the
  event/automation job once a day. Events still run straight after each action;
  only reminders and scheduled campaigns wait for the daily run. On Vercel Pro, set
  `/api/cron/events` back to `* * * * *`.
- To keep timed messages on time without paying, have a free outside scheduler
  (for example cron-job.org) request `https://<your address>/api/cron/events` every
  5 minutes with the header `Authorization: Bearer <CRON_SECRET>`.
- To deploy again after changes, push to `main`; the database updates itself.
