# Suprasuta Job Search & Tracker

Find roles from job boards, remote boards and company career pages in one place. Score them, generate a tailored CV and cover letter for the ones you choose, apply yourself, and track every status. Your data stays with you.

Repo: https://github.com/Narashiman-K/Suprasuta-Job-search-tracker

## How it fits together

- **Vercel site (web/)**: landing page and connector only. It holds no user data, no keys and no search results.
- **Local helper (helper/)**: installs on the user's Windows or Mac computer. It runs the searches, scoring and CV writing, and saves everything to the storage the user picks. The browser talks to it on localhost.
- **Storage**: a folder on the computer, Google Drive, OneDrive, Azure Blob, AWS S3 or Google Cloud Storage. The user chooses; the helper asks for the narrowest permission.
- **AI keys**: the user adds keys for the models they use (ChatGPT, Gemini, Claude, Grok, DeepSeek, OpenRouter, Cloudflare, Ollama and others). Keys are encrypted on the user's computer, never sent to Vercel, never logged. If one model fails or hits a limit, the helper switches to the next.
- **Humanizer**: runs on every CV and cover letter before it is saved.

## Phases

1. Local helper: profile, storage adapters, encrypted keys, search (boards plus company career pages), scoring, CV and cover letter, status tracking.
2. Web screens: dashboard with Run Search, Score and Generate buttons, onboarding guide.
3. Vercel landing page, privacy policy, terms, disclaimer.
4. Windows and Mac installers.
5. Storage connectors one by one, each with a step-by-step setup guide.

## Theme

`theme/suprasuta-theme.css` carries the Suprasuta look, taken from the Astrology app's rashi cards: element colours, lit card gradients, saffron and indigo glow, night-sky dark mode.

## Setup guides

For users (storage):
- [Azure Blob Storage](docs/setup-azure-blob.md)
- [AWS S3](docs/setup-aws-s3.md)
- [Google Cloud Storage](docs/setup-google-cloud-storage.md)

For the developer (one-time app registrations, needed before the Drive and OneDrive buttons can work):
- [Google Drive app registration](docs/setup-google-drive-app-registration.md)
- [OneDrive app registration](docs/setup-microsoft-onedrive-app-registration.md)

## Deploying the landing page

Create a Vercel project from this repo with **Root Directory** set to `web/landing`. No build command. The custom domain is jobs.suprasuta.in.
