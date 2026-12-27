# Submitting Suprasuta Job Search to the Microsoft Store

The Store signs the app, so people who install it from there get no SmartScreen warning. The installer on GitHub stays unsigned.

## 1. Reserve the name (once)

1. Open https://partner.microsoft.com/dashboard, then **Apps and games**, **New product**, **MSIX or PWA app**.
2. Reserve `Suprasuta Job Search`.
3. Open **Product management**, **Product identity**. Check the values against `appx:` in `electron-builder.yml`. They must match exactly:
   - Package/Identity/Name: `Narashiman.SuprasutaJobSearch` (assumed from the earlier apps, so check it)
   - Package/Identity/Publisher: `CN=005C2E45-50DB-47BC-8A87-8C363696127C`
   - PublisherDisplayName: `Narashiman`

If one differs, correct `electron-builder.yml` and build again.

## 2. Get the packages

On GitHub: **Actions**, **Build installers**, open the newest run, and download `microsoft-store-packages`. It holds one `.appx` for x64 and one for ARM64. To make new ones, press **Run workflow**.

## 3. Fill in the submission

- Pricing: Free, all markets, public.
- Category: Productivity.
- Privacy policy: `https://jobs.suprasuta.in/privacy`. Website: `https://jobs.suprasuta.in`.
- Age rating: answer the questionnaire as the app is. It has no user-to-user content and no purchases.
- Packages: upload both `.appx` files, Windows 10/11 Desktop only.
- Screenshots: at least one, 1366 x 768 or larger. Use a test profile, not your own data.

**Reason for runFullTrust**

> This is a desktop (Electron) application packaged as MSIX. runFullTrust is required for desktop applications. The app has no background tasks, services or startup entries.

**Description**

> Find roles from company career pages, score them against your experience, and keep track of every application in one place. For each role you choose, the app writes a tailored CV and cover letter in Word and PDF, and a short message to the recruiter. You read them, change what you like, and apply yourself. The app never submits an application for you.
>
> Your data stays in the folder or cloud storage you pick. Scoring and writing use an AI service through your own key, or Ollama on your own computer. Search, tracking and basic keyword scoring work without a key.

**Notes for certification**

> No account is needed. 1. Under New profile, type a name, a folder such as C:\JobTest and a passphrase of 6 or more characters, then press Create and test. 2. In Roles, press Run search (internet needed, about a minute), then Score new roles. 3. Change a role's status and open Report. Writing a CV needs the tester's own AI key, added under AI keys. Without one the app says so.

## 4. Submit

Press **Submit to the Store**. For updates, raise the version in `desktop/package.json` and `helper/package.json`, build again and upload the two new packages.
