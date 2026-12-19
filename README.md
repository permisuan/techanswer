# Tech Answer

Customer portal for a mobile heavy-duty mechanic: customers send fault codes
(from https://faultcode.pages.dev), truck, VIN and photos, or request a service
call; the mechanic replies and schedules. See `CLAUDE.md` for how it works.

## Cloudflare setup (one time)

1. Workers & Pages → Create → Pages → Import an existing Git repository →
   `permisuan/techanswer`. Production branch `main`, framework None,
   build command empty, build output directory `public`.
2. Storage & Databases → D1 → Create database `techanswer-db`.
3. Optional: R2 → enable (needs a card on file; free up to 10 GB) → Create
   bucket `techanswer-photos`. Without it photos are kept in the D1 database.
4. Pages project → Settings → Bindings → Add, for Production and Preview:
   D1 database `DB` → `techanswer-db`; if R2 is on, R2 bucket `PHOTOS` →
   `techanswer-photos`.
5. Settings → Variables and Secrets → Add → type Secret, name `ADMIN_CODE`,
   value: a long passphrase.
6. Deployments → retry the latest deployment so the bindings take effect.

Then open `<site>/admin`, log in with the admin code, and add customers. Each
customer gets a login link to text them.

## iPhone notes

- Photos: "Take photo" opens the camera directly in Safari.
- Notifications on iPhone only work from the Home Screen app: Share → Add to
  Home Screen, open it from there, tap "Turn on notifications".
