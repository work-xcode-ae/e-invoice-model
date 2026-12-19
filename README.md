# Model E-Invoice — website, customer portal and staff panel (React + Vite)

The front end of the Model E-Invoice platform (BRD v2.1). It reads and writes through the API in the `mei-api` folder.

## Run
1. Start `mei-api` (Visual Studio, *http* profile). It answers on `http://localhost:5227`.
2. In this folder:
```bash
npm install
npm run dev      # http://localhost:5173 — works with the API
```
| Command | What it does |
|---|---|
| `npm run dev` | The real site. `/api` is forwarded to `API_TARGET` in `.env.development` |
| `npm run demo` | Sample data in the browser only. No API, nothing is saved on a server |
| `npm run build` | Production files in `dist/`. The API must answer on the same address under `/api`; another address: `VITE_API_URL` in `.env.production` |

## Accounts in Development (created by the API on an empty database)
| Who | Email | Password |
|---|---|---|
| Super Admin | admin@modelfc.ae | Admin@2026 (you choose your own at the first sign-in) |
| Admin · Finance · Support · Sales Agent · IT | manager@ · finance@ · support@ · sales@ · it@modelfc.ae | Demo@2026 |
| Customer: Manager (ABC Trading) | demo@modelfc.ae | Demo@2026 |
| Customer: Manager · Accountant · Viewer | omar@ · sara@ · priya@abctrading.ae | Demo@2026 |

Staff sign in with a 6-digit code. Without a mail server the code is in the API window (log).
In `npm run demo` the code is on the screen and the login page has one-click accounts.

## Staff roles (BRD 4.1)
The matrix is in `src/services/staff.js` and is the same as in the API. The API decides; the screens only hide what a role cannot do.
- **Super Admin**: everything; approves refunds, unlinking and discounts.
- **Admin**: customers, tasks, leads, reports. **Finance**: bank transfers, invoices, returns approved refunds, closes the month, reconciliation.
- **Support**: documents, linking, tickets, asks for refunds. **Sales Agent**: own leads. **IT**: integrations, logs, technical settings.

## Where things are
```
src/services/http.js        requests, session, file downloads
src/services/live.js        all data of the API for the screens (cached, read again after every change)
src/services/liveReports.js sales and overview figures
src/services/*.js           the sample-data version (npm run demo) and shared rules
src/pages/                  website, login, registration, cart
src/pages/dashboard/        customer portal
src/pages/admin, staff/     staff panel
src/utils/day.js            calendar days in the user's time zone (do not use toISOString for a day)
```
Partner programme, advertising and WhatsApp are outside this phase and stay hidden.

## Languages (English / العربية)
- Switch in the navbar (desktop and mobile). The choice is remembered per browser.
- Arabic switches the whole page to right-to-left (`<html dir="rtl" lang="ar">`) and uses IBM Plex Sans Arabic.
- English text is the translation key: `t('Packages')`. Arabic lives in `src/i18n/ar.js` … `ar7.js`.
  To add a text: wrap it in `t('…')` and add the same English string with its Arabic in `ar7.js`.
- Values go in placeholders: `t('Renew {name}', { name })`.
- In `npm run dev`, any text without an Arabic translation is collected in `window.__missingAr` (open the console in Arabic mode).

## Brand (MEI Logo & Color Scheme)
- Deep Navy `#092F58` · Ocean Teal `#3DB4D2` · Muted Gold `#C99B5B` · Champagne `#E7BE7D`
- Logo files in `public/brand/`: colour mark for light backgrounds, white mark for navy backgrounds.
- Wordmark: thin, widely spaced uppercase (Montserrat 300). Fonts are bundled via `@fontsource`, no Google Fonts call.
