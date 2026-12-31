# The online backup

Steps marked **(not tried)** have only been checked against Wrangler's own help and code, because trying
them needs a Cloudflare account. Wrangler is Cloudflare's command-line tool.

## How it works

- Every set is saved on the phone first, then sent to a small online store within seconds. With no signal
  it waits.
- The store is a Cloudflare Worker with a database, on the free plan. It is only for your devices: each one
  sends the same private key.
- If two devices change the same thing, the later change wins.
- Every Monday at 09:00 UTC the store copies itself, unless nothing changed. It keeps the last 8 copies.
- Anyone who gets into your Cloudflare account can read the data, so protect that account well.

## Going live

You need a free Cloudflare account, this Mac and the phone. If you import from FitNotes, do that first and look through it: once the
backup is on, the import cannot be taken back.

1. In the project's folder, install its tools and sign in to Cloudflare in the browser **(not tried)**:

   ```sh
   npm install
   npx wrangler login
   ```

2. Run this in the same folder **(not tried online)**:

   ```sh
   npm run backup
   ```

   It asks before each thing it makes: the database, its tables and the store. Wrangler may ask for a name for your `workers.dev` address.
   Then it asks for the fingerprint of the phone. That is in the app under Settings, Online backup, with buttons to share or copy it.

3. On the phone, enter the address that the script ends with, and press "Check and turn on". The app says what is missing, if anything.

The script can be run again at any time. What is there stays, and nothing is asked twice but the store itself and the fingerprint.

The phone makes the key by itself, and it stays there. The fingerprint is its SHA-256, which is no secret: the key cannot be worked
out from it. The store only holds the fingerprint. Do not put the address in this repository: a stranger who has it cannot read anything, but
could use up the free plan's requests for the day.

### After the first days (not tried)

In Cloudflare's dashboard, open the `replog` Worker and look at the processor time (CPU time) of its requests.
The free plan allows 10 ms each. If many come close, the store needs changing.

## When it runs

- Two seconds after a change, or ten when more keep coming. Also when the app opens, is left, or is online again.
- After a failure it tries again, at first after 5 seconds and later every 5 minutes.
- An import or a restore of a file ends a backup that is running. It goes on after that.
- The first screen says something only when a change has waited for 7 days. Settings always shows when the last backup was.

## An import from FitNotes

Settings can take the import back only until the backup is turned on: it removes the rows for real, and once the store or another
device can have them, that would not reach them. From then on the app refuses, also after the backup is turned off. Taking it back leaves no
deletion behind, so the file can be imported again.

## Another phone, or a new one

- **The old phone is at hand:** on it, open Settings, Online backup, "Add another phone". On the other one, choose "I have a key already", and
  enter the address and the key.
- **It is lost:** on the new phone, open Settings, Online backup, and run `npm run backup` with its new fingerprint. The script also shows the
  address. The new phone then gets everything, and the lost one can no longer read or change anything online.

## Changing the key, or losing it

Losing the key loses nothing: your data stays on your devices and online. If someone else may have it, turn the backup off on the phone, choose
"Make a new key", and run `npm run backup` with the new fingerprint. The old key stops working at once. Enter the new one on your other phones.

If you keep the key at all, keep it in a password manager. Never put it in this repository or a chat.

## Bringing back a weekly copy

In the app: Settings, Online backup, "Bring back a weekly copy". It brings back what was deleted since the copy, also what you deleted on
purpose. Everything else stays as it is now.

## Putting the whole database back in time (not tried)

Only for when the store itself is damaged. Cloudflare's free plan can go back 7 days. First close RepLog on
every device. Then put in your own date and time, in UTC and not your local time, and answer `y` when asked:

```sh
npx wrangler d1 time-travel restore replog --timestamp=2026-01-31T12:00:00Z
```

Before opening RepLog again, always run this. It gives the store a new id, which makes every device send all it
has. Without it, a device may not notice what is missing online.

```sh
npx wrangler d1 execute replog --remote --command "UPDATE store SET id = lower(hex(randomblob(16)))"
```

## Updating (not tried)

- **A new version of the app adds a table:** run `npm run backup` again. Until then the store refuses the new table, the app says so, and
  changes wait on the phone.
- **It adds a column:** nothing to do. The store keeps rows as they are sent. Rows and weekly copies from before get the default of the column
  when a phone reads them.
- **One phone has a newer version than another:** the store then refuses the older one, which says that it has to be updated. Its
  changes wait on it, and nothing is lost.

## Limits of the free plan

Cloudflare allows 100,000 written rows a day. Measured on this Mac:

- A first upload of 5,000 rows, such as sets, writes about 10,000.
- A weekly copy writes about 2 for each row held. So it would reach the limit near 50,000 rows, many years
  away. The copy would then fail, and the older copies would stay.
