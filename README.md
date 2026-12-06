# Snow Ops

A back office for a small snow removal company. One or two drivers use an iPad in the truck. Someone in the office opens a Google Sheet and can read every customer, visit, and invoice as ordinary rows. The iPad app is a website you install on the Home Screen. It keeps working when the truck has no internet, and uploads the next time it sees Wi-Fi.

The app is two pieces:

- **The driver and office screens** are a static site in the `web` folder. A service worker stores those screens on the iPad, so a reload with no signal still opens the app. The map, the route, and the geofences are saved on the device too.
- **The database** is a Google Sheet. An Apps Script web app is only the connection: the iPad posts JSON to it. The script writes the rows, looks up addresses, and builds invoice PDFs.

An Apps Script page by itself cannot do this. Google wraps that page in a sandbox frame, and a frame cannot install a service worker. If the iPad reloaded that page out of Wi-Fi range, the driver screen would be blank until the truck was back in range. Offline is the normal day, not a rare miss, so the screens live outside that frame. The Sheet is still the place the office reads the data.

## What you need

- The Google account that should own the spreadsheet and send invoice email. Use the business account. Nothing in this repo is tied to a particular account.
- A computer with [Node.js](https://nodejs.org) (to run the checks) and [clasp](https://github.com/google/clasp) (`npm install -g @google/clasp`).
- A free static host for the `web` folder. This repo is set up for GitHub Pages at [https://wsb76-ui.github.io/Snow-ops/](https://wsb76-ui.github.io/Snow-ops/) (capital S). Do not open `index.html` from the desktop. Location and the offline save both require https.

## 1. Create the spreadsheet

1. In the business Google account, create a spreadsheet named `Snow Ops`.
2. Choose **Extensions → Apps Script**.
3. In the Apps Script project, open **Project settings** and copy the **Script ID**.

## 2. Push the script

```bash
cp .clasp.json.example .clasp.json
```

Put the Script ID in `.clasp.json` in place of `YOUR_SCRIPT_ID`. Do not commit `.clasp.json`.

```bash
clasp login
clasp push
```

`clasp push` uploads the `src` folder. The first time, approve the permissions it asks for: spreadsheets, Drive files (photos and PDFs), Google Docs (used for a moment while making a PDF), and Gmail. Gmail is used to send invoices and, once you turn reply checking on, to read replies on those invoice threads.

In `src/appsscript.json` the timezone is `America/New_York`, which matches Armstrong County. Change it before you run setup if the shop clock should be different. Times in the sheet are in that timezone.

## 3. Build the tabs

In the spreadsheet, reload the page. Use the **Snow Ops** menu:

1. **Set up sheets**. This creates the tabs, a `Snow Ops Photos` folder, and a `Snow Ops Invoices` folder.
2. **Import the route list** if you want the accounts from the paper route list. The names are not in this public repo. Keep `data/route-sheet.csv` on your own computer (it is in `.gitignore`). Paste that file onto the **Import** tab, header row included, then choose **Import pasted customers**. Each new row is marked **Needs office review** and **Needs address/pin**, because the paper list has names and route order but no street addresses. Run it again and it skips names that are already there. `data/route-sheet.example.csv` shows the columns with a fake row. **Load Armstrong route sheet** only adds rows if you filled `ROUTE_SHEET` in `src/RouteData.gs` on your machine. Do not commit that filled-in file.
3. **Load sample data** only if you want a few fake stops, with pins, so you can try billing. **Remove sample data** deletes only those fake rows.

You can also run `setupSheets`, `loadRouteSheet`, `seedSampleData`, and `clearSampleData` from the script editor.

## 4. Set the PINs

In Apps Script, open **Project settings → Script properties** and add:

| Property | Value |
| --- | --- |
| `DRIVER_PIN` | a numeric PIN for the truck |
| `ADMIN_PIN` | a different numeric PIN for the office |

They are not in the code. Use at least 4 digits. The same driver PIN is shared by whoever is in the truck. It is a gate for the link, not a personal login.

## 5. Deploy the connection

1. **Deploy → New deployment → Web app**.
2. Execute as **Me** (the business account that owns the sheet).
3. Who has access: **Anyone**.

Use **Anyone**, not “Anyone with a Google account.” The truck iPad is not signed into that Google account, and the stricter setting also breaks the connection from the driver app.

Copy the web app address. It ends in `/exec`. When you change the script later, open **Manage deployments**, edit this same deployment, and choose **New version**. Keep the same `/exec` address so the iPad does not think it is a new site. Sync the iPad before you publish a version if visits are waiting to upload.

Opening that address in a browser shows a short note. It is not the driver screen.

## 6. Publish the driver app

This repo deploys the `web` folder to GitHub Pages when `main` changes. The site address is `https://wsb76-ui.github.io/Snow-ops/`. The manifest `start_url` and `scope` are `/Snow-ops/`, and the service worker takes its scope from the folder it is served from, so a lowercase `/snow-ops/` is not used.

After the pull request is merged, turn Pages on once:

1. Open the repository on GitHub and go to **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**. Leave it there. Do not choose **Deploy from a branch**.
3. The merge to `main` runs **Deploy GitHub Pages** (`.github/workflows/pages.yml`). That workflow uploads the `web` folder with `actions/upload-pages-artifact` and publishes it with `actions/deploy-pages`.
4. If that first run fails because Pages was still off, turn the source on, then open **Actions → Deploy GitHub Pages → Re-run jobs**.
5. When the run is green, open `https://wsb76-ui.github.io/Snow-ops/`. The path is case-sensitive. `https://wsb76-ui.github.io/snow-ops/` is a different path and will not serve this app.

On the iPad, on Wi-Fi:

1. Open `https://wsb76-ui.github.io/Snow-ops/`.
2. Paste the `/exec` address when asked. It is remembered on the device. The office **Settings** screen can change it later. You can also set `apiUrl` in `web/config.js` before you deploy. That file is not a secret. The PINs still guard the API.
3. Enter the driver PIN. The office PIN opens the dashboard instead. From there, **Driver screen** switches over.

`node scripts/make-icons.js` rewrites the icon files if they are missing. They are already in `web/`.

The route, visits, photos, and GPS trail are stored in the iPad (IndexedDB), not in a cookie. Use the Home Screen icon after you add it, not a separate Safari tab, so there is one queue.

## iPad truck setup

The truck iPad is Wi-Fi only. A Garmin GLO 2 supplies GPS to the iPad. iOS then gives that location to every app, including this one. The driver app does not pair with the GLO 2 itself. It reads the accuracy number iOS reports (`coords.accuracy`) and shows it as `GPS ± 8 m` or similar. Green is a tight fix, red means the receiver probably dropped. GPS works with no internet. Uploads wait until the iPad joins Wi-Fi at the shop, at home, or on a hotspot. The queue is the normal path, not a backup for a bad day.

Do this once, on Wi-Fi.

- [ ] Charge the Garmin GLO 2, turn it on, and pair it in **Settings → Bluetooth**. Leave it powered whenever the truck is in use. In **Settings → Privacy & Security → Location Services**, turn Location Services on.
- [ ] Open the driver app in Safari. Allow Location **While Using** when asked. Confirm the screen shows a GPS accuracy such as `GPS ± 8 m`. If it stays on `No GPS` or the number is hundreds of meters, check that the GLO 2 is still on and paired.
- [ ] **Share → Add to Home Screen.** After that, open Snow Ops from the icon, not from a Safari tab.
- [ ] **Settings → Display & Brightness → Auto-Lock → Never.**
- [ ] In the Shortcuts app, add a personal automation: **When Charger is Disconnected → Lock Screen**, set to **Run Immediately** with no confirmation. The iPad locks when the truck shuts off. Unlocking brings the driver screen back. The shortcut does not close the app.
- [ ] Mount the iPad and keep it plugged into truck power so the screen can stay on.
- [ ] Optional: **Settings → Accessibility → Guided Access**. Turn it on only if you want the iPad stuck on one app. Skip it if you use the Navigate button. Guided Access blocks Split View, and opening Apple Maps, Waze, or Google Maps full screen pauses the driver screen so the geofence stops logging.
- [ ] If you use Navigate, put Snow Ops and Maps side by side with Split View or Stage Manager so both stay active. The pin map on the driver screen does not need this. The driver who knows the area can stay in Snow Ops.
- [ ] At the shop on Wi-Fi, tap **Sync now**. The “waiting to upload” count should clear and a last-synced time should appear. Customers, storms, and route edits made in the office show up only after this sync.

The screen has to stay open to watch the lot fences. A website cannot track location while iOS has frozen the page. The app asks for a wake lock, and Auto-Lock Never plus truck power is what actually keeps it awake. When you leave the app and come back, it takes a fresh fix immediately. If the GPS timestamp falls in the gap, that time is used for the arrival or departure. If the only fix is the moment the screen woke up, the visit is marked so the office can see the time is uncertain.

A native app, or a small iOS shell around this same page, could keep a location watch while the screen is locked. A website, including this one, cannot. The service worker already fixes the other hole: after one online visit, the screen itself reloads with no signal.

## A day on the route

The map is the main screen. Pins are gold until that stop is finished, then green. The truck is the white dot. Tap a pin to open the stop. On a wide iPad the stop sits beside the map. On a phone it sits under the map.

When the truck enters a lot’s circle, that customer pops up. Arrival time is recorded by itself. Leaving the circle, and staying outside it for about 45 seconds, records the departure. A short wobble in the GPS does not split the visit. If two lots overlap, or the accuracy is poor, nothing starts on its own. Pick the stop from the list.

The only required taps are **PLOW**, **SALT** (the paper sheet calls this Spread), **WALKS**, and **STONE** (aggregate stone, for the icy days). Stone is on every stop. Its price is the amount on that property, or the default in Settings when the property price is blank. Any combination is fine. Then **Done**. Start and end stay automatic. **End visit** is there when the GPS never sees the truck leave.

Stops with no pin show **Needs address/pin** and do not pop up by themselves. Drive there and tap **Set pin to where I am**. The fence starts working immediately. The street address is filled in later, when the iPad can reach Google. The office can also type an address and look the pin up, or set the pin from a phone that is standing on the lot. Address lookup is biased toward Armstrong County, Pennsylvania (Kittanning, Ford City, Worthington, Cowansville, Adrian, Rosston, Reesedale). Change **geocodeBias** in Settings if that should ever move.

If the truck sits for about 45 seconds where no customer is (30 to 90 seconds in Settings), the screen asks **New stop here?** **Add customer** is always on the bottom bar too. The form saves on the iPad first. The name is typed, and the service address starts from the GPS pin. Choose Contract, Per visit, or Call-in, and check how they pay: Cash, Venmo, Check, or Card/other. The new stop can be logged right away. It is marked **Needs office review**.

Call-in / one-time residential accounts are not pending stops. They stay off the route list and off the map pins. If the account is active and has a pin, driving into that circle still opens the card. They are billed only for visits that were actually logged.

**Next stop** moves the map to the next unfinished stop in route order. **Navigate** is the small button that hands the pin, or the address if there is no pin, to Apple Maps, Waze, or Google Maps. Pick the app under **More**. The in-app map is not turn-by-turn. If the iPad has no signal, pins and the truck still draw on a plain grid. Map tiles the driver has already viewed are kept. The app does not download tiles ahead of time.

The header shows how many visits are waiting to upload, the last sync, and **Sync now**. Sync also runs when the iPad comes online, about every 45 seconds while it is online, and when the app is brought back to the front. Uploads go in small batches. Sending the same visit again does not create a second row. A correction made in the office is kept if the iPad uploads that visit later.

## Office

Open the same site with the admin PIN.

- **Dashboard**: unpaid invoices, how many stops are done in the open storm, and this season’s visit and invoice totals.
- **Customers**: edit the account, turn **Active** off to hide a stop from the route without deleting history, and turn it back on later. Set contract, per visit, or call-in, which services the contract includes, the season amount, billing emails, how they pay, and each stop’s prices, route run, order, radius, and pin. A driveway is about 50 meters. A big lot should be wider. **Big lot** uses the larger default.
- **Storms**: start a storm with the date, start time, snowfall, and temperature, the same header as the paper sheet. Starting one closes the storm that was open. Close it when the route is done.
- **Visits**: fix a time, the services, or void a bad row.
- **Billing**: its own admin page. The driver screen has no way to open it. Pick a date range and create drafts. Open a customer’s history: every visit with the date, arrival, departure, and which of plow, salt, walks, and stone were done. **Email invoice** sends from the business Gmail and lists every service with its date and time. Put billing emails on the customer (more than one is fine, separated by commas). **Text invoice** opens the Messages app with the amount filled in. It does not send by itself. A texting service such as Twilio could send from the script later. That is not wired up. **Mark sent by mail** is for accounts with no email. **Paid now · cash**, **Paid now · Venmo**, and **Check received** mark the invoice paid and store the method and date. Voiding puts a seasonal installment back so it can be drafted again.
- **Settings**: the Apps Script web app address (saved on this device), business name, season dates, the default stone price, fence timing, and the geocode area. **Load Armstrong route sheet** and **Run pasted import** are here too.

After the first emailed invoice, run **Snow Ops → Turn on invoice reply checking** once in the spreadsheet. About once an hour the script looks at replies on those Gmail threads, logs them on the invoice, and flags the invoice for attention. It only opens threads it stored when the invoice was sent. The Google account will be asked for permission to send and read mail for that reason.

To bring in another old list, paste it on the **Import** tab, header row included, then run the import. The route CSV uses the same path. A name column is required. A blank address is allowed and marked Needs address/pin. Unknown columns are kept in the notes. If a column should map to a real field and does not, add its header to `IMPORT_ALIASES` at the top of `src/Logic.gs`.

## How a bill is built

Each customer is either billed per visit or on a contract.

- **Per visit** and **call-in** accounts have a price for each service. Plow, salt, walks, and aggregate stone each become their own invoice line, with the date and the arrival and departure times. Stone uses the price on that stop, or the default stone price in Settings when the stop has none. Call-in accounts are billed only for visits that were logged.
- **Contract** accounts have a season amount, split into equal installments (the last one takes the leftover cents). An installment due in the date range is one line. Services the contract includes are listed at $0, with the date and time, so a corporate invoice still itemizes the work. A service left off the included list is billed at that stop’s price.
- A visit that is still open, or was voided, is not billed. Doing the same visit twice does not bill it twice. Voiding an invoice releases it.
- Customers who still **need office review**, or who have no billing type yet, are left out and named in the warning. Accounts brought in from the route CSV start in that state on purpose. Set the prices and the contract, clear the review flag, then draft invoices.
- A draft that would be $0 is skipped. A service with no price warns you instead of sending a silent zero.

The salt amount in bags is not on the driver card. The office can still type a bag count on the visit. It does not change the price.

## Sheet tabs

| Tab | What it holds |
| --- | --- |
| Customers | Name, phone, billing emails, how they pay, contract / per visit / call-in, which services the contract includes, season amount, active, needs review |
| Properties | Service address, lat/lng, radius, route run and order, plow, salt, walks, and stone prices, needs a pin, notes such as a gate code |
| Storms | Open or closed, date, start, snowfall, temperature |
| Visits | One row per stop in a storm, arrival and departure, plow, salt, walks, GPS accuracy, photo link. The visit id comes from the iPad so a retry updates the same row |
| GpsPoints | Breadcrumb for that visit |
| Installments | The season schedule. Status moves to invoiced when a draft is created |
| Invoices and InvoiceLines | Draft, sent, paid, or void, payment method, Gmail thread, reply-needed flag, PDF link |
| InvoiceReplies | Replies picked up from those Gmail threads |
| Settings | Business name, season, fence sizes, Armstrong County geocode box |
| Import | Paste area for an old list |

## Checks without a Google account

```bash
npm test
```

That rebuilds `web/js/logic.js` from `src/Logic.gs` and tests the geofence, the idle “new stop” timer, billing, walks, installments, and the route-sheet columns. It does not call Google. The first real save of a property, the first PDF, and the first email still need the business account.

## Still open

- Prices and which services a season contract includes are not on the paper sheet. The office has to fill those in before the first real billing run.
- The paper route list is not in this public repo. Keep it as `data/route-sheet.csv` on your computer and paste it onto the Import tab. Rename any account in the office screen if a spelling should change.
- QuickBooks, a customer portal, card payments, and weather-triggered dispatch are not in this version. The sheet is plain on purpose so an export can be added later.
- Invoice email depends on the business Gmail account’s sending limits.
- OpenStreetMap tiles are fine for one truck. If more devices start loading the map all day, put a different tile address in `web/js/map-view.js`.
- True background GPS, with the screen locked and no app in front, needs a native app later.
