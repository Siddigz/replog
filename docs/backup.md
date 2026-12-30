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

You need a free Cloudflare account and a password manager. Run all commands on this Mac. Start in the project's
folder and install its tools, Wrangler among them:

```sh
npm install
```

Run everything after this from its `server` folder:

```sh
cd server
```

### 1. Sign in (not tried)

This opens the browser, where you sign in yourself.

```sh
npx wrangler login
```

### 2. Make the database (not tried)

```sh
npx wrangler d1 create replog --update-config=false
```

It prints a `database_id`. Do not copy it anywhere: Wrangler finds the database by its name. The id stays out
of `wrangler.jsonc` because this repository may become public.

Then make the tables, and answer yes when asked:

```sh
npx wrangler d1 migrations apply replog --remote
```

### 3. Put the store online (not tried)

```sh
npx wrangler deploy
```

The first time, it may ask you to choose a name for your `workers.dev` address. It ends by printing the
store's address, which the app will ask for. Do not put it in this repository either: a stranger who has it
cannot read anything, but could use up the free plan's requests for the day. Until step 4 the store refuses
everyone.

Check that Wrangler left the settings file alone. This should print nothing:

```sh
git diff wrangler.jsonc
```

If it shows a `database_id`, take that line out before committing anything.

### 4. Make the key

The key goes into your password manager and your devices. Never put it in this repository or a chat. These
commands do not show it or leave it in the Terminal's history.

Make a key and copy it:

```sh
openssl rand -hex 32 | tr -d '\n' | pbcopy
```

Paste it into a new entry in your password manager and save. Then copy it from there, so that you know the
saved one is right. This should say 64:

```sh
pbpaste | wc -c
```

Give the store the key's fingerprint (its hash). The key cannot be worked out from it. **(not tried)**

```sh
pbpaste | tr -d '\n' | shasum -a 256 | cut -c 1-64 | npx wrangler secret put KEY_HASH
```

### 5. Check it (not tried online)

Put the whole address that Wrangler printed, with its `https://`, in place of `ADDRESS`. Without the key, this
should end in 401:

```sh
curl -s -w ' %{http_code}\n' ADDRESS/api/copies
```

With the key still copied, this should print `[] 200`:

```sh
pbpaste | sed 's/^/Authorization: Bearer /' | curl -s -w ' %{http_code}\n' -H @- ADDRESS/api/copies
```

If it says 401, the clipboard may have been emptied, which some password managers do by themselves. Copy the key
from your password manager again and repeat step 4 from the check that says 64.

Then clear the clipboard. If you use a clipboard history, delete the key there too.

```sh
pbcopy < /dev/null
```

### 6. After the first days (not tried)

In Cloudflare's dashboard, open the `replog` Worker and look at the processor time (CPU time) of its requests.
The free plan allows 10 ms each. If many come close, the store needs changing.

## An import from FitNotes

Import the FitNotes file, look through it and be sure of it before the backup is set up, on one device only.
Settings can take the import back only until then: it removes the rows for real, and once the store or another
device can have them, that would not reach them. From then on the app refuses.

A deletion is always newer than an imported row, which is dated 0. So a store that already holds deletions of
imported rows, such as from an earlier try, would delete a fresh import. Start with an empty store.

## Changing the key, or losing it

Losing the key loses nothing: your data stays on your devices and online. Do step 4 again, then enter the new
key on each device. The old key stops working at once. A device without the new key keeps its changes until it
has it.

If someone else may have the key, do the same straight away.

## Restoring a weekly copy

There is no screen for this yet. The code is there and tested; the app's Settings will offer it later.

It brings back what was deleted since the copy, also what you deleted on purpose. Everything else stays as it
is now.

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

If a new app version adds a table or a column, put the store online first and install the app after:

```sh
npx wrangler deploy
```

The other way round, the store can refuse what the new app sends, and nothing is backed up until it is updated.

## Limits of the free plan

Cloudflare allows 100,000 written rows a day. Measured on this Mac:

- A first upload of 5,000 rows, such as sets, writes about 10,000.
- A weekly copy writes about 2 for each row held. So it would reach the limit near 50,000 rows, many years
  away. The copy would then fail, and the older copies would stay.
