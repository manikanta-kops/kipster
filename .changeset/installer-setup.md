---
"@kipster/installer": minor
---

Adds `kipster setup check|fix STEP` for first-run setup on a Mac. Each step (ai, brew, database, backend, disk) reports whether it is ready as one JSON line, and `fix` makes it ready when it can: it installs PostgreSQL 18 and pgvector with Homebrew, creates Kipster's database logins and installs Kipster Backend.

Setup finds Homebrew's PostgreSQL 18 by its data directory, so it works on any port and leaves every other PostgreSQL on the Mac alone. If another program uses its port, setup moves it to a free one, unless it already holds other databases.

The backend app is now named Kipster Backend (`Kipster Backend.app`), so it no longer shares its name with the desktop app. Its bundle ID is unchanged.
