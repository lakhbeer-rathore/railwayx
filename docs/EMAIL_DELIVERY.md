# Email delivery

RailwayX uses [Nodemailer SMTP transport](https://nodemailer.com/smtp). Application configuration lives in the ignored `.env`. Start with the [example environment](../.env.example).

## Development mailbox

Set `MAIL_TRANSPORT=local` in the local backend environment. The application writes raw `.eml` files to the operating system's temporary `railwayx-local-mail` directory or `MAIL_LOCAL_DIRECTORY`. In PowerShell, open the folder with `explorer.exe (Join-Path ([IO.Path]::GetTempPath()) 'railwayx-local-mail')`. Messages contain short-lived verification codes and can contain demonstration passenger details. Use synthetic accounts and keep the mailbox private. This mode is unavailable with `NODE_ENV=production`.

## Gmail SMTP

Enable 2-Step Verification and create an app-specific password if your Google account supports app passwords. Put these settings in the ignored local `.env`, replacing the placeholders. Restart the backend. Register using an inbox you control and check confirmation, cancellation and spam folders. [Google app password instructions](https://support.google.com/accounts/answer/185833)

```dotenv
MAIL_TRANSPORT=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=your-inbox@example.test
SMTP_PASS=
MAIL_FROM=your-inbox@example.test
MAIL_FROM_NAME=RailwayX
```

Set `SMTP_PASS` to the app-specific password. For providers using port 587 set `SMTP_SECURE=false`; the transport requires STARTTLS. Never place credentials in a frontend variable or tracked file.

## Delivery guarantees

Signup verification and recovery use direct delivery. Recovery responses do not wait for SMTP and disclose no delivery result. A process restart or SMTP failure can require requesting a new code. OTPs are kept out of the outbox.

Booking confirmation, partial/full cancellation and queue promotions enqueue deduplicated events inside the reservation transaction. The worker claims one event with `FOR UPDATE SKIP LOCKED`, holds a two-minute lease, sends outside the transaction and acknowledges by lease ID. Failures retry up to five times with 15, 30, 60 and 120 second backoff. An interrupted claim can be reclaimed when its lease expires. Terminal delivery metadata is pruned after 14 days. A process crash after SMTP accepts mail can cause duplicate delivery. The outbox keeps booking and passenger IDs, and the worker reads the current booking for the message and PDF attachment. Bookings with no verified active recipient record a failed delivery state.

Automated tests mock SMTP. Local file delivery is separate from actual inbox verification. See [QA evidence](TEST_RESULTS.md).
