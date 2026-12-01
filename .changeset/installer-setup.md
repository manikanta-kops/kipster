---
"@kipster/installer": minor
---

Adds `kipster setup check|fix STEP` for first-run setup on a Mac. Each step (ai, brew, database, backend, disk) reports whether it is ready as one JSON line, and `fix` makes it ready when it can: it installs PostgreSQL 18 and pgvector with Homebrew, creates Kipster's database logins and installs Kipster Backend.
