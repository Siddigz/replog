# The online backup

Each set you log also goes to an online copy at Cloudflare, in an account of your own. If the phone is lost, a new one gets everything from there.
It is free.

Nobody has done this with a real Cloudflare account yet. The steps marked **(not tried)** were only tested with a stand-in for Cloudflare.

## Setting it up

You need this Mac and the phone. If you import from another app, do that first and look through it: once the backup is on,
the import cannot be taken back.

1. On the Mac, open Terminal. It is in Applications, Utilities.
2. Type `cd` and a space. Drag the RepLog folder from Finder into the window, and press Enter.
3. Type this and press Enter **(not tried)**:

   ```sh
   npm run backup
   ```

   - Your browser opens. Sign in to Cloudflare there, or make a free account, and allow Wrangler, which is Cloudflare's own tool.
   - Back in Terminal, it says what it will make and in which account. Type `y` and press Enter.
   - Cloudflare may ask for a name for your address. Type any short name, and answer yes to the rest.
4. It asks for the fingerprint of your phone. On the phone, open RepLog, Settings, Online backup, and press "Share". Send it to your Mac, for example
   by email. Copy it there, paste it into Terminal and press Enter. It is no secret.
5. Terminal shows an address. Type it on the phone, and press "Check and turn on".

If something is missing, Terminal or the phone says what to do. You can run `npm run backup` again at any time: what is there stays. Ctrl+C
stops it.

## What goes there

Everything in RepLog: your workouts, body weight, notes and the places of your gyms. Not the key, and not the files you export.

- Changes go within seconds. With no signal they wait on the phone, where everything is saved first.
- Every Monday the online copy keeps a weekly copy of itself, if anything changed. It keeps the last 8.
- If two phones change the same thing, the later change wins.
- Only a phone with your key can read or change it. So can anyone who gets into your Cloudflare account, so protect that well.

The first screen of the app says something only when a change has waited for a week. Settings always shows when the last backup was.

## A second phone

On the first phone, open Settings, Online backup, "Add another phone". On the second one, choose "I have a key already", and enter the address and
the key.

## A new phone after a lost one

On the new phone, open Settings, Online backup. Run `npm run backup` on the Mac, as in steps 1 to 3 above, and send it the fingerprint of the new
phone. Then type the address, which Terminal shows again. The new phone gets everything, and the lost one can no longer read or change anything online.

## The app says that the key was changed

- **You changed it on another phone:** press "Enter the new key". The other phone shows it under "Add another phone".
- **You did not:** run `npm run backup` on the Mac and send it the fingerprint of this phone. Other phones then need the key of this one.

## A new key

Losing the key loses nothing. If someone else may have it, press "Turn off on this phone", then "Make a new key". Run `npm run backup` and send it
the new fingerprint. The old key stops working at once. If you keep a key at all, keep it in a password manager, never in this folder or
a chat. Then, on the phone, press "Check and turn on".

A key only ever goes to one address. If the address is a new one, make a new key too.

## Getting back what was deleted

In the app: Settings, Online backup, "Bring back a weekly copy". Everything deleted since that day comes back, also what you deleted on
purpose. The rest stays as it is now.

## After an update of RepLog

If the app says that your online copy is too old, run `npm run backup` again **(not tried)**. When it asks for the fingerprint and this is the
same phone as before, just press Enter. Until then changes wait on the phone.

More for whoever works on RepLog is in [Building](building.md#online-backup).
