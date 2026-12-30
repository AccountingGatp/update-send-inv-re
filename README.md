# GATP invoice mail review

A small Vercel app that reads one Gmail mailbox, lists it like a mail client, and asks OpenAI whether any message means a new invoice should be created.

A new invoice is indicated when a message says a billed amount will change from a date. Example: “there will be an increase in rent from January 8.” Newsletters, receipts, and requests for an invoice that already exists are not flagged.

The sidebar has two items: **Inbox** and **Invoice review**.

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

1. Import this folder as a Vercel project. Framework preset: Other. No build command. Output is served from `public/`, and `api/` becomes serverless functions.
2. Add the environment variables above. Redeploy after saving them.
3. Add the deployment URL’s `/api/oauth/callback` path as an authorized redirect URI, then open the site and connect Gmail.
4. Set the date range, load mail, and run **Review for invoices**. The review covers the first 25 messages currently loaded. Narrow the dates if there are more.

The refresh token is stored in a signed HttpOnly cookie in the browser that completed Connect Gmail. It is not written into the repository. Set `ACCESS_PASSWORD` before sharing the Vercel URL. Mail contents are sent to OpenAI only when you run a review.

## Export invoices

Use Node.js 20.19 or later. In Invoice review, select flagged messages for one customer and choose **Create invoice**. Each selection creates one editable line. Check the effective date and description, enter the product/service and full USD rate, and adjust quantities or add lines as needed. Changing the selection and reopening the editor starts a new draft.

Excel downloads the six line-item columns as an XLSX workbook. PDF also requires the issuer, customer, invoice number, terms and dates. Payment methods are display text. Exports do not send mail, collect payments or store invoices.
