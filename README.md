# Tampermonkey-GuruShots

Tampermonkey userscripts for [GuruShots](https://gurushots.com/).

## Scripts

| File | Description |
| --- | --- |
| `scripts/GuruShots_Challenge_Times.user.js` | Shows each challenge's original countdown alongside its end time, and replaces Upcoming "Voting starts soon" with real start times from the challenges API |
| `scripts/GuruShots_Auto_Vote.user.js` | Adds a robot VOTE button before VOTE on each Active card and a robot VOTE ALL button beside the sort dropdown. Votes pictures on each gallery page until the exposure meter is full, then submits. Skips a contest that shows Finalizing results. If a contest shows Voting starts soon, Auto Vote closes that dialog and Auto Vote All continues to the next contest |

## Local Tampermonkey environment

Run Chrome with Tampermonkey force-installed so scripts can be developed against
the live site:

```bash
./browser/bin/dev.sh
```

That will:

1. Apply a Chrome enterprise policy that force-installs Tampermonkey
2. Launch Chrome with a dedicated profile and DevTools on `:9222`
3. Enable **Allow User Scripts** (required on Manifest V3)
4. Sync `scripts/*.user.js` into Tampermonkey
5. Open https://gurushots.com/

Sign in in that Chrome window, then open Challenges / Discover to see end dates.
Open Challenges / Active to use Auto vote.

After editing a userscript:

```bash
python3 browser/bin/install-userscript.py
python3 browser/bin/install-userscript.py --script scripts/GuruShots_Auto_Vote.user.js --script-name "GuruShots Auto Vote"
```
