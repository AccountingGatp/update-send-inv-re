# GATP invoice mail review

A small Vercel app that reads one Gmail mailbox, lists it like a mail client, and asks OpenAI whether any message means a new invoice should be created.

A new invoice is indicated when a message says a billed amount will change from a date. Example: “there will be an increase in rent from January 8.” Newsletters, receipts, and requests for an invoice that already exists are not flagged.

**Upload** opens first. Uploads stay in memory for the current check. Reloading clears them. PDF previews use PDF.js. Excel and CSV previews display formatted cell values by sheet. For scans, supply a searchable PDF. For multiple uploads, use Current invoice to switch files.

Select the invoice date and choose **Check invoice**. This searches the full local calendar month, including archived Gmail messages from john.sonmez@gmail.com. Connect Gmail from Inbox first. Only subjects or current message text explicitly identifying RE1 or Real Estate 1 qualify. Untagged replies, mixed numbered projects and attachment-only mentions can be missed.

Checking sends extracted invoice rows and matching messages to OpenAI in groups of up to 12. Select a change to inspect the email quote and highlighted invoice row. Missing items without a row appear above the preview. Red indicates an absent charge, orange a different amount and green a match. Ambiguous evidence requires manual review. The check never writes to QBO or edits the invoice. Verify results manually, especially corrections across groups. Email attachments are excluded.

## What you configure

Copy `.env.example` to `.env` for local use. In Vercel, set the same names under Project Settings → Environment Variables. Do not commit `.env`.

| Name | Purpose |
| --- | --- |
| `GMAIL_CLIENT_ID` | OAuth web client id |
| `GMAIL_CLIENT_SECRET` | OAuth client secret |
| `GMAIL_SENDER_EMAIL` | The mailbox this app is allowed to read |
| `OPENAI_API_KEY` | Used only for the invoice decision |
| `OPENAI_MODEL` | Optional. Defaults to `gpt-4o-mini` |
| `ACCESS_PASSWORD` | Optional passphrase for the page |
| `GMAIL_REFRESH_TOKEN` | Optional. Leave blank and use Connect Gmail |

The existing send-only Gmail token cannot read mail. Connect Gmail again from this app so Google grants read access.

## Google Cloud

1. Enable the Gmail API on the same OAuth project.
2. On the OAuth web client, add every redirect URI you will open:
   - Local: `http://localhost:3000/api/oauth/callback`
   - Vercel: `https://YOUR-DOMAIN/api/oauth/callback`
3. If the consent screen is in Testing, add the mailbox as a test user. Testing refresh tokens can expire after seven days.

## Run locally

```sh
npm ci
npm start
```

Open http://localhost:3000, choose **Connect Gmail**, and approve view access for `GMAIL_SENDER_EMAIL`.

## Deploy on Vercel

1. Import this folder as a Vercel project. Framework preset: Other. Build command `npm run build`. Output is served from `public/`, and `api/` becomes serverless functions.
2. Add the environment variables above. Redeploy after saving them.
3. Add the deployment URL’s `/api/oauth/callback` path as an authorized redirect URI, then open the site and connect Gmail.
4. Set the date range, load mail, and run **Review for invoices**. The review covers the first 25 messages currently loaded. Narrow the dates if there are more.

The refresh token is stored in a signed HttpOnly cookie in the browser that completed Connect Gmail. It is not written into the repository. Set `ACCESS_PASSWORD` before sharing the Vercel URL. Mail contents are sent to OpenAI when you run a review or create drafts from selected emails.

## Export invoices

Use Node.js 20.19 or later. Run `npm ci` and `npm start` to build the browser export module and start the local server. On Vercel use `npm run build` with output directory `public`.

Select flagged messages in Invoice review and choose **Create invoice**. The app reads the selected email bodies using an OpenAI model supporting structured outputs. Each customer gets a separate editable draft. Switch between drafts to check source lines and compare totals. Flat charges use one unit. Known income categories follow the import template. Verify amounts, dates and customer assignments before using a draft.

Excel retains the six line-item columns. PDF includes available billing details. Both downloads run in the browser. The app does not send invoices or update QuickBooks.
