# RepLog: design decisions

RepLog is a personal gym app for one person: quick to use mid-workout, and it works offline. First how the main rules work, then
what was chosen and why. The numbers are judgement calls, not measured.

## Rules in short

**Weight and reps.** They come from the last time with that exercise, or on that machine.

- Only the first of the heaviest sets goes up: one more rep, and at the top of the range (8 to 12 at first) or 2 reps over what was
  suggested, one step more weight from the bottom of the range. The other sets stay as they were.
- After more than 2 weeks without the muscle, last time's numbers are repeated. After more than 4 weeks the weights are 90 %, after more than 8
  weeks 80 % and after more than 16 weeks 70 %. On the way back, reaching the suggested reps earns a whole step each time, up to the old weight.
- A machine without a history starts from 80 % of the weight on another machine for the same exercise.

**Next exercise.** Three at a time, each with its reason, from what was done or added before and can be at this gym.

- Muscles are taken in areas, each with its usual days of rest: from 4 for the chest and the back to 10 for small ones such as the neck. An
  area scores higher the longer it rested for that, and the more often it was in the last 20 workouts.
- Rested areas come before those trained yesterday or today, then big muscles before arms before small ones. Small ones wait until two
  exercises were done.
- In an area, the muscle that rested longest comes first, and its exercises of the last 60 days take turns.
- When nothing they have done or added trains a main muscle, the last of the three is a common exercise for it, marked "New".
  In the first six workouts, on a day without a focus, a muscle group never trained comes before one trained yesterday or today.
  After those, New is always the last.
- The sets of an area in the last 7 days are held against its usual week, the median of the 8 before. From a quarter more, others that
  are due go first until it rested 6 days, but none that is not due. At half or less, it goes before others of its size once it is due.
  Nothing is hidden for it.

**Usual workout.** The median number of exercises of the last 10 workouts, or of those for the same kind of day, with at least 4. The kind is
the one chosen, or the one that today's exercises make clear, as in the names of earlier workouts. Home counts apart. An exercise on two
machines counts once. The screen says "4 done, you usually do 6" or "4 done, usually 7 on push days", then "That's your usual workout" or
"That's your usual push day", and the suggestions stay.

**Arriving.** Once a gym's place is saved, the app reads the location when it opens, comes back to the front or a workout starts, and
chooses the saved gym within 200 m. It never does so in the background. Start does not wait for it: a workout without a set goes to
the gym that is found, unless its place was chosen by hand, from 5 minutes before Start on. One with a set never moves by itself.
The time at the gym runs from the arrival. A workout that is never ended closes 2 hours after its last set.

**Reminders.** One a day at most: after 3 days without a workout, or when the weekly goal needs every day that is left. It comes 2 hours
before the usual time, or the evening before when that is in the morning or not known yet. After 3 in a row without a workout it
comes once a week. Its buttons are "I'll go" (the evening before) or "In 1 hour" (on the day), "Ask again" (a day later) and "Not this week".

**Saving.** Every set is saved on the phone when it is logged. If two devices change the same thing, the later change wins. The end that the app gives a workout left open is dated just after its last change, so that an end by hand wins.

## Decisions

| Decision | Chose | Didn't choose, and why |
|---|---|---|
| Platform | One Expo codebase: Android app plus a web app for iPhone | Web only: can't send reminders or beep while locked. Two native apps: twice the work |
| iPhone | Web app for now; the same code can become an iPhone app later | iPhone app now: free installs expire after 7 days, and the paid account is US$99 a year |
| Suggested weights | Only the heaviest set goes up; lighter after a long break | Raising every set: lighter sets are mostly warm-up. A learned model: simple rules are enough and can be explained |
| Pull-ups with a belt or on the assisted machine | One history, with help saved as a weight below 0 and written as "Help 50 lb" | Two exercises: the way from help to added weight would be cut in two. A column of its own: everything that compares weights would need both. An app from before this refuses a backup that holds help, so every device needs an update first |
| Which gym | Checks the location when the app opens, comes back to the front or a workout starts | Tracking in the background: more battery and permissions for little gain |
| Asking for the location | When a gym's place is saved | When the app opens: a question before it is clear what it is for |
| Reading the location | Android's own service, once | Google's: not needed for one reading |
| A gym or Home chosen by hand | Stays until the next arrival | The location always wins: it would undo a choice at every opening |
| Start before the location is known | Starts at once at the gym used last, and goes along when another is found before the first set. A message says so, with an Undo | Waiting for the location: up to 20 seconds at every Start. Moving sets by itself: a wrong location would change what was logged |
| A message over the buttons at the top | A tap puts it away, unless it has an Undo | Waiting 5 seconds for it: the buttons under it seem dead. Letting taps through: they would press what is not seen |
| Another gym chosen mid-workout | The whole workout moves, and what it added to the first gym is taken back. The message has an Undo | Moving only what comes next: one machine's history would be split between two gyms |
| Hidden or taken back at a gym, but used there on another phone | A set logged after that brings it back | The last change always wins: the other phone's set would be out of sight |
| Machines | Each model has its own history | Merging similar machines: the same weight feels different on each |
| First time on a machine | A guess at 80% of the weight on a similar machine, then its own history | Empty boxes: no help. The full weight: it may be far too heavy on another model |
| Merged machines | One points at the other, and both count as one | Moving the sets: another phone may still be logging on the old machine, and it can't be undone |
| Reminders | Weekly goal plus days since the last workout, timed from habits | Fixed gym days: they do not fit weeks that differ |
| Time at the gym | From arrival to End workout, shown live, and the same afterwards in Stats and earlier workouts | Detecting when you leave: needs background tracking |
| Widget | One on the Android home screen, which can be made large or small | Several: the lock screen already shows the rest timer |
| What the widget goes by | A small list of dates that the app hands over, without a widget only when it is left, so it is right for weeks without the app | Reading the database: its tables and rules would be there twice. Ready texts such as "2 days": wrong after midnight |
| Drawing the widget | Android's own views, with the words and plates as pictures | Glance: it brings a second way of making screens into the app, and the font needs pictures there too |
| Start on the widget | Opens the app and does what its own button does. Each tap counts once, and only from the widget itself. During an import or while something is saved it says why nothing started | Starting in the background: the rules would be written twice. Without counting: opening the app from the recent ones could start a second workout |
| The bell of the widget | Asks for the reminder without opening the app, then shows its time. With notifications off it opens the app, which asks for them | Always opening the app: one more screen for a small thing |
| Storage | Saved on the phone first, then backed up online | Online only: gyms have bad signal |
| Overlapping saves | One at a time, in a queue | Letting them mix: a double tap could make two machines, and a failed sync could undo a logged set |
| Backup | Cloudflare free plan | Supabase: free projects pause after a week unused. Google Drive: the web app would keep asking to sign in, and it stores whole files |
| Key of the backup | The phone makes it, and the computer only gets its fingerprint | Made on the computer: a secret would have to travel to the phone. A password: it could be guessed |
| Where the key is kept | In the app's own database, where the workouts are, and in no export | Android's key store: one more package, and the key opens nothing that is not beside it already |
| Setting up the backup | One script, which names all that it makes and asks once | Steps to copy by hand: more to get wrong. A question for each thing: nobody can judge them one by one |
| Address of the store | The key only goes to a server that answers as a store does, and never to a second address | Sending it to whatever address was typed: a typing mistake would give it away |
| When a backup fails | Settings says why. The first screen says something only after 7 days | A message each time: gyms have bad signal |
| Row from before a new column | Gets the default of that column | Sending every row again after an update: a day's writes of the free plan |
| Workout ended by a phone that had not seen its last sets | Goes on, or ends at its real last set | Waiting for the network before old workouts are closed: the app must open without it |
| Workout removed as empty on another phone | Comes back when it has a set after all | The deletion wins: sets logged with no signal would be out of sight |
| Hidden on another phone after the set, before the workout moved to that gym | Stays hidden until the next set there | Bringing it back: nothing tells when a workout moved, so what was hidden on purpose would come back too |
| Files exported by older versions | Can always be restored, brought up to date one version at a time | Only files of the same version: an old export would be worth nothing |
| Reminding of an export | Settings says when the last one was | A card on the first screen: one more thing there |
| Android's own backup | Off | On: the data would also go to a Google account, outside the app's own store |
| Updates of the app | It installs new versions itself, from its releases on GitHub | A server of its own: one more thing to run. Expo's updates: they cannot change the native parts, and need a server or an account. An app store: this is for one person |
| When an update is installed | Only after a tap on "Close and update", and never during a workout | By itself: Android closes the app for it |
| Checking for updates | Once a day on Wi-Fi, and at once with a button | On mobile data too: a download is about 40 MB, so there it needs a tap |
| Trust in a download | Must match the release's checksum, app and version, and Android refuses another signing key | Trusting the address alone: a download that was cut off or mixed up would only fail at the end |
| Signing key of a release | Compared with a certificate kept in the code, also for the first one | Only with the last release: a first one with the wrong key could never be updated |
| Version numbers | One whole number, in `app.json` | A name such as 1.2.0 beside it: two numbers to keep in step |
| Records | Separate for each machine | One for all: a big number on an easy machine hides progress on a harder one |
| Pictures | Everkinetic's free drawings (CC BY-SA 4.0), recoloured with the main muscle in red | Photos: they may not match the look. Other sites' drawings: not free to use. Videos: large |
| Look | Dark slate with gym plates as the theme | Bright or neon styles: tiring in a gym |
| Keeping screens up to date | Each reads again after any saved change | Tracking what each change affects: more code, and easy to get wrong |
| Screens behind another | Wait to read until they are in front again | Reading at once: it would slow down the set being logged |
| Parts of the screen | Written for this app | A ready-made set: it would have to be restyled piece by piece to match the design |
| Tapping the body figure | Counts for the closest muscle | Only an exact hit: some muscles are smaller than a fingertip |
| Muscle groups | Five on screen, tracked one by one underneath | Biceps and triceps apart: too much to read. Tracking only five: a triceps day would count for biceps |
| Today's focus | Optional buttons such as Push, Pull and Legs | Saved routines: setup to keep up to date, and machines differ between gyms |
| Name of an earlier workout | The type that was chosen, or else what was done when that is clear | Always "Workout" without a choice: says little in a list. A name for every one: wrong on mixed days |
| Pull days | Rear shoulders, lower back and the deadlift also count as pull | Only by main muscle: a usual pull day with face pulls or deadlifts would be called upper or full body |
| Days on a suggestion | Since the muscles it was picked for were trained, as the reason for it | Since that exercise was done: it did not say why it was offered |
| What to suggest | What was done or added before, for the muscles that rested longest for what is usual | Everything the gym has: it offered exercises never done. Only days of rest: small muscles came before chest and back |
| Muscles that are due | Chosen first once past their usual days, though a card for chest, back, legs or shoulders stays above an arm | The score alone: the lower back never came up in eight weeks |
| Something new | One of the three, whenever nothing they do trains a muscle or a part of one | A list of new exercises: more to read. Once a week: a gap would stay longer. First for as long as a muscle was never trained: some leave one out on purpose |
| New at a gym | Also what the gym is not known to have, saying so | Only what it is known to have: machines never used there would never come up |
| Upper chest, rear shoulders and the like | Used for choosing, and named only in the reason | As muscles of their own: too specific to read everywhere |
| Small muscles | Near the end of a workout, one at a time | Whatever is most overdue: curls and crunches pushed out chest and back |
| History without a gym, or at another one | Suggested at every gym, with "If your gym has it" | Only what the gym is known to have: after an import, or at a new gym, almost nothing was left |
| Suggestions they ignore | Step back after three workouts, worked out from the history | Saving what was on screen: more to keep and sync for a rough rule |
| A suggestion swiped away | Gone until another type of day is chosen or the screen is left. The next one of the same ranking comes in at the bottom. A New one moves up with the others, and no second one follows it | Saving it, or counting it as passed over: it only says not now. The one below in the same area at once: five chest exercises could follow each other |
| Ranking the suggestions | Fixed rules | A learned model: too little history yet. A small one may replace the ranking later, only if it does better than these rules |
| When a workout is enough | Learned from their own workouts, in one quiet line | A number to set, or a plan: one more thing to keep up. A message, or no more suggestions after it: it would nag on a long day and stop a good one |
| The size without a chosen kind of day | That of all workouts, until three exercises or more make the kind clear. The line names the kind it goes by | From two exercises on: an upper or full body day can begin with two for push. Only when it is chosen: a push day would be compared with leg days |
| Sets in a week | Held against the owner's own usual week, and only to change the order | A fixed number for each muscle, such as 10 to 20: it would be a goal to fail. Showing the sets: the same |
| The week that is compared | The last 7 days. For little, the same weekday a week ago counts too | Weeks from Monday: every Monday would have had little. Only 7 days for both: a muscle trained twice a week would seem to have had half before each workout |
| The reason on one that had little | "Legs, little this week", when that moved it up | Beside the days since: it took a second line, and the days are on the plates above |
| A muscle with plenty this week | Waits until it rested 6 days | Until the week is over: one chest day a week was held back when it came a day early after a long one |
| The week after a break, or with fewer than 3 weeks | Has no say | Comparing all the same: everything would have had little |
| Usual size and week with imported workouts | They count only when no exercise is left to import. A body weight that is left does not matter. When that is not known, as after a restore, with an import of an older version or with files of two apps, only the workouts logged here count | Counting them always: half imported ones look smaller than they were. Asking: a question for something that solves itself after a few workouts |
| A workout that the app ended | Counts for the usual size, as its exercises were all logged | Leaving it out: one who never presses End workout would never see a usual size |
| End workout | At once, with Undo on the first screen | A question first: one more tap every time. Nothing: a slip would cut the workout in two |
| Opening the app during a workout | Straight to the workout | The first screen: one more tap between sets |
| Training at home | A place beside the gyms that starts empty and has only what is added there | A gym with every free weight on: it would suggest a barbell at home. No place at all: the same |
| What a gym has | Built from what is logged, plus a list to tick | Logging only: a machine never used there would never be suggested |
| Same name at two gyms | Two machines unless said otherwise | Assuming one: mixed numbers are hard to separate |
| Taking a machine out of a gym | Its history is kept, and ticking it again brings it back | Deleting it: a slip would cost the history |
| At which gyms an exercise is | A switch for each in its settings, for a machine about that machine. With more than four, one row that opens them. Switching one on never asks whether it is the same machine | Only "Not at this gym": a machine could be put at another gym only from there |
| Settings when no machine is here yet | Are about the only imported machine, if that is at no gym. Only a gym switched on says that it is here: after any other setting the first set is still asked about, and after No the new machine keeps the unit, step and plates. With several, or one at another gym, "Which machine?" comes first | A new machine: a switch or a note would quietly make one beside the imported history. Going on with the imported one after any setting: two histories could mix without a word |
| A gym switched on and off again while the settings are open | Is as it was before | Hiding the machine there: a slip would take it out of what is suggested |
| Switching off the gym where you are | Goes back to the workout, with Undo. The sets of today stay | Staying on the exercise: it would ask at once which machine this is |
| Adding a machine with a name that is taken | Asks whether it is the same one | Refusing it: two gyms, or one, can have two of a kind |
| Two machines with one name at one gym | A new one gets a name of its own, with a free one filled in. Where names are still equal, the lists add what was done last | Leaving them equal: sets would go to the wrong one |
| Reading a label | An open-source reader inside the app, as a trial | Google's ML Kit: reports usage to Google, and part of that cannot be switched off. Tesseract: more mistakes on photos |
| Order of a gym's machines | Ticked ones first, set when the list opens | Sorting after each tick: rows would move under the finger |
| Joining machines | Can be undone right after, as a whole | Undoing it at any time: sets logged since could not be told apart |
| Deleting a machine | Offers joining it first, and it can come back later | Deleting for good: its history would be lost |
| Deleting a gym | Its workouts and machines are kept | Deleting them too: the history is worth more than the gym |
| Deleting the gym of an open workout | Refused until the workout is over or moved. If another phone deletes it, the workout has no gym | Allowing it: sets and questions would point at a gym that is gone |
| Changing an exercise's name | Any exercise. One that came with RepLog is still found by RepLog's name, an import goes by that name, and an empty name brings it back | Only for those added in the app: the owner's own words would not fit. A name beside the first one: a change of the tables for little |
| Changing an exercise's muscles | Only for exercises added in the app | The library's too: its pictures and suggestions go by them |
| Corrections of the bundled exercises | Reach an exercise that was never changed on the phone. One that was stays as it is | Always: they would undo the owner's changes. Column by column: more to keep for something rare |
| Imported machines | The import asks at which gyms each is, with nothing chosen. Not sure is fine: then RepLog asks after the first set at a gym is saved | One gym for the whole file: machines differ. Filling in a likely gym, or Home from the category in the file: it would look like an answer. Asked before the first set: a question in the way of logging |
| Where an imported exercise without a machine is done | At a gym, at home or both, with at least one chosen. Two that become the same exercise are at the places of either | Only one: some are done at both. Taking it off Home for the one done at a gym: it would be hidden where it is done |
| Home switched off for an exercise that an import put only there | The gyms that were off stay off when it is at another gym. On again in the same opening, all is as before | Only Home changing: every other gym would switch itself on |
| Home said at an import, after it was switched off by hand | The answer counts, as for a machine. A guess does not | The switch winning: the answer would do nothing, without a word |
| Places said while importing | Dated from 500, which nothing else uses, so that they go when the import is taken back. What a set or a switch put there stays. Over an older "not at this gym" it is dated after that, and kept in a list on this phone | A list of them beside the rows: lost after a restore. A new column: a change of the tables for little |
| Double tap on Log set | Saves one set | Two sets, one to delete: easy to miss between sets |
| Weight and reps | Always at the same place, right above Log set; only the sets above them scroll | Scrolling with the rest: after many sets they would be out of sight |
| Weight of a machine without plates | When older sets did not include it, it is added to those sets once, with Undo | Adding it each time they are read: it went wrong when machines were joined or a workout moved, and was missing from exports |
| Weight of a bar | Always 45 lb (20 kg). Only an EZ bar has a setting, 20 lb at first, since those weigh 14 to 31 lb | A setting for each: other bars do not differ, and it was one more line to read |
| A suggested weight that the bar cannot make | The nearest one it can, such as 47 or 52 lb with a bar of 22 | The weight as it is: the plates would make something else |
| Settings entered before the first set | The imported machine is still offered after that set, and gets those settings | Making no offer: the old sets would stay apart |
| Searching at a gym | What other gyms have comes last, under its own heading | Hiding it: a machine that is new at this gym would seem to be missing |
| Several muscles chosen in Find | Exercises that work all of them, mostly or a little. If none do, those that work some | Any of them at once: a longer list than for one muscle |
| Muscle buttons | Six groups, the most used first. One opens at a time, right under its row on the same background as its button | All 17 in sight: too much at once. One row to scroll: most went unnoticed. A small point at the button: easy to miss |
| Muscles that no exercise works together | Hidden once something is chosen, worked out from the exercises. In a row that still has buttons their places stay empty, and an empty row goes | Closing every gap: buttons would change places. Keeping empty rows: a blank band above the only button left |
| Opening an exercise without a workout | Asks to start one | Starting it at once: just looking would count as a workout |
| Exercise settings | Each change is saved at once | A Save button: one more tap, and changes lost when it is forgotten |
| Kind of an exercise | Fixed after its first set | Always free: machines have their own history and barbells do not, so sets would be out of sight |
| Rest timer | Only the seconds left, on the exercise screen; the buzz comes on any screen | Buttons to skip or add time: not needed, and one more thing on the screen |
| Beep with the phone locked | A small service that runs only during a rest, with an alarm behind it | Alarms alone: they cannot lower the music or show the countdown. `expo-notifications`: the same |
| Without permission for notifications | The beep all the same, without the countdown on the lock screen | Only a buzz while the app is open: a refusal is about notifications, not about the rest |
| Reminders while the app is closed | The app hands the phone half a year of ready texts, also for days without one | Working them out in the background: the rules would be written twice |
| Best lifts | Best weight at each number of reps | Only the heaviest: hides progress at higher reps |
| Body weight | One a day, and saving again corrects it | Several a day: a typing mistake would stay |
| Unit of body weight | Its own, chosen where it is entered | The unit of the app: gyms have plates in lb, and a scale at home can be in kg |
| Looking back | A calendar that scrolls from the first month to this one, with a dot on each day for every muscle group trained. The days of the 12 weeks can be tapped too | A list of cards: long, and no sense of when. Days marked only as trained: each would have to be opened to see what was done. Dots for muscles worked a little too: most days would have nearly all five |
| Changing a name | A pencil beside the name in the settings of an exercise. It opens both names of a machine, its own and that of the exercise, and closing saves them | A row or a field among the settings: the name took the first place, though it is rarely changed. The pencil on the page itself: in the way while training |
| Height of a line chart | At least 15 % of the highest value, 5 % for body weight | From the lowest to the highest value: 5 lb more would look like a leap |
| Usual times | A chart like the one of the usual days, in blocks of 3 hours | "Mostly around 6 pm" beside the days: it hides a second usual time. Each hour: too many bars to read |
| Workouts in another time zone | Left out of the usual times when their day differs from the day here. The rest count by the phone's clock now | Storing the zone of each workout: a new column, for something rare. It can come later, for new workouts only |
| Tapping a small day | Opens the closest workout within a fingertip | Only an exact hit: the squares are smaller than a fingertip. Larger squares: another look |
| Correcting an earlier workout | In the same way as today's, and it keeps its times | Opening it again: the timer and the length would be wrong |
| Trophies on earlier workouts | What was a record at the time | What still is one: they would disappear as you get stronger |
| Importing from another app | Each exercise by itself, with all its sets at once, or the rest together when none is left to check. One can be taken back and answered anew | Only all together at the end: answering three looked like importing them, and nothing was there. Importing at once and correcting later: wrong matches would hide among the right ones |
| Recognising an exercise of the file | Its sheet has the heaviest set and the last three workouts in the file's own unit, and opens all of them | Only the number of sets and the last day: names given in passing say too little |
| Choosing what an exercise becomes | Only sets the answer. The sheet stays with Import on it | Importing with the choice: a wrong tap would bring its sets |
| The order of single imports | Makes no difference: the places in a day, the list of Home and an added empty weight come out as when all come at once | Going by what came first: the same file would give other workouts each time |
| What is imported | Read from the rows, which also say what an exercise became. For Settings, the id of one row of each is kept on the phone | A list of what was imported: it would be wrong after a restore, or after the import was removed in Settings |
| Going on with an import on another day | The answers stay, and the file is chosen again if Android closed the app | Keeping the content of the file: a second copy of it, for one tap less |
| Starting an import over | Forgets the answers and takes back what came from that app | Also what came from other apps: it is not in the list that starts over |
| Names in an import | The name in RepLog on top, the one in the file under it | The file's name on top: people give those in passing, and they are gone after the import |
| Names of imported machines | What the exercise is called now, until the machine gets a name of its own. The name in the file is kept in the unused column `model`, and shown where two share a name | RepLog's name saved as text: it would stay behind when the exercise is renamed. The name in the file as the title: see above |
| Files of Strong and Hevy | Read into the same form as a FitNotes backup, with ids made from the start of the workout, the exercise and the number of the set | An import for each app: three sets of rules. Random ids: a later file would bring every set again |
| A CSV file whose workouts all began at another time than here | Refused when most of the days here that it spans fit only with the clock moved, with how to take it in: neither app says in which time zone it writes the start. A trip whose moved starts fall on other real workouts is not noticed, and removing the import is the way back | Taking it: every set would come in twice after a trip. Moving it back by a guess. Refusing for one workout that fits: a corrected start would block every later file |
| What a CSV file leaves unclear | Asked, named as left out, or the file is refused | A guess: pounds taken for kilograms would spoil every suggestion |
| What an import lacks, such as the gym and the time of a workout | Left empty, also when the gyms of a machine are known | A likely one: it would look like something that was recorded |
| Taking an import back | Its rows are deleted for good, told by their ids, and only before the online backup is turned on | Marking them deleted: the marks would get in the way of importing again, or of a restore. Keeping what was changed since: an empty weight entered once would keep half of it |
| Deleted here, still in a restored file | Stays deleted, and the app says how many | Bringing it back: a restore would undo what was deleted on purpose |
| Asking about a new gym | Only when the location is surely at none of the others, and never again after a no | Asking at any place without a gym near: a poor reading at a known gym would ask too |
| Permissions in Settings | Says what is allowed, and opens Android's own page. For the battery it opens Android's question, until it is allowed | Asking for all of them there: each is asked for when it is needed |
| Finding out why the app froze or failed | A log of the last few thousand things on the phone, more than an hour of use: times, places of taps, and names of screens, sheets and kinds of buttons. The owner sends it with a row in Settings | A service that collects crashes: it would send data by itself. Names of exercises or the texts of errors in it: they can be personal |
| Licences of the libraries | Listed from what a release build really contains. The build stops when the list is out of date | A list by hand only: it would miss what a library brings along. A package that collects them: it sees only npm or only Android |
| Left out | | Calories, social features, badges, ready-made programs, supersets and monthly recaps: not needed, and they make the app busier |
