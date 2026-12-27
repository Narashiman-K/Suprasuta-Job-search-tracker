# Design and security notes

## Data rules
- One profile per person on the computer. Another person on the same computer, or on another computer, cannot see it.
- Everything personal (facts.md, base CVs, applications, CVs, cover letters, history, settings) lives in the user's chosen storage. The helper keeps no copy elsewhere.
- Vercel stores nothing about users. The connector only checks that the helper is running at localhost and opens the screen.

## Keys
- Encrypted at rest with a key derived from a passphrase the user sets, using the operating system's secure store where available.
- Sent only from the helper to the AI provider the user chose. Never to Vercel, never in URLs, never in logs or error reports.
- Plain wording for the disclaimer: encryption and local-only storage greatly reduce risk but no software can promise zero risk; keep your computer secure and revoke a key if you suspect a leak.

## Searching
- Runs only on the user's computer, from the user's own network.
- Sources: Indeed, Naukri, Glassdoor, remote boards, company career feeds (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Oracle, SuccessFactors, Eightfold, Amazon and IBM). Sites that block automated reading, such as Workday, are only linked. Each role keeps the direct apply link to the company's own page where one exists.
- LinkedIn is import-only (the site blocks automated searches).
- The app never submits an application. The user applies and then sets the status.

## Public product to-do
- Privacy policy, terms, data deletion steps, a clear note on job-site terms of use, and a consent step before each cloud connection.
