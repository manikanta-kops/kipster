---
"@kipster/installer": minor
---

Adds `kipster setup check|fix STEP` for first-run setup on a Mac. Each step (ai, brew, database, backend) reports whether it is ready as a JSON line, with progress lines before it, and `fix` makes it ready when it can: it installs PostgreSQL 18 and pgvector with Homebrew, creates Kipster's database logins and installs Kipster Backend.

Setup finds Homebrew's PostgreSQL 18 by its data directory, so it works on any port and leaves every other PostgreSQL on the Mac alone. If another program uses its port, setup moves it to a free one, unless it already holds other databases.

The backend app is now named Kipster Backend (`Kipster Backend.app`), so it no longer shares its name with the desktop app. Its bundle ID is unchanged.

Model downloads are three to four times faster, continue after a lost connection or in a later attempt, and stop only when no data arrives instead of after 30 minutes.

`Kipster Backend.app` has an `access` role that tells the desktop app whether Full Disk Access is on.
