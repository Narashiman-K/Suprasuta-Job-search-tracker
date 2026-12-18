# Register the Google Drive app (for the developer, one time)

This is for the person publishing Suprasuta Job Search & Tracker. Users never do this. You are creating the app identity that lets any user press "Connect Google Drive" and give the app access to **one app folder only**. The app asks for the `drive.file` permission, which can see only files the app itself creates. Google treats it as a low-risk permission and does not require a paid security review.

Time: about 30 minutes, plus a wait for domain checks if Google asks.

## 1. Project
1. Go to https://console.cloud.google.com and sign in with the Google account that will own the app (use a long-term account, not a work one you may lose).
2. Project picker at the top, **New project**, name `Suprasuta Job Search`, **Create**. Select it.

## 2. Turn on the Drive API
1. Menu, **APIs & Services**, **Library**.
2. Search `Google Drive API`, open it, click **Enable**.

## 3. Set up the consent screen (called Google Auth Platform in newer consoles)
1. Menu, **APIs & Services**, **OAuth consent screen** (or **Google Auth Platform**), click **Get started**.
2. **App information**: App name `Suprasuta Job Search & Tracker`. User support email: yours. Click **Next**.
3. **Audience**: choose **External**. Click **Next**.
4. **Contact information**: your email. **Next**. Tick the policy box, **Continue**, **Create**.
5. Open **Branding**:
   - App logo: optional (a logo triggers an extra brand check, so you may skip it for now).
   - **Application home page**: `https://jobs.suprasuta.in`
   - **Privacy policy**: `https://jobs.suprasuta.in/privacy`
   - **Terms of service**: `https://jobs.suprasuta.in/terms`
   - **Authorised domains**: `suprasuta.in`
   - **Developer contact email**: yours. Click **Save**.
6. If Google asks you to verify that you own `suprasuta.in`, open https://search.google.com/search-console, add the domain, and add the TXT record it shows at wherever you manage your DNS. Then return and save again.

## 4. Choose the permission (scope)
1. Open **Data Access**, click **Add or remove scopes**.
2. Find `.../auth/drive.file` ("See, edit, create and delete only the specific Google Drive files you use with this app"). Tick it. Add nothing else.
3. Click **Update**, then **Save**.

## 5. Create the sign-in client
1. Open **Clients**, click **Create client**.
2. **Application type**: **Desktop app**. Name: `Suprasuta helper`.
3. Click **Create**. Copy the **Client ID** and **Client secret** (or download the JSON).
   - For a desktop app, this secret is not truly secret and ships inside the app. Still, keep it out of the public code: put it in GitHub, under **Settings, Secrets and variables, Actions**, as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. For testing on your own computer, put them in a file I will tell you the name of (it is git-ignored).
   - Do not paste the secret into chat.
4. Desktop clients accept the local sign-in address (`http://127.0.0.1` with any port) automatically. No redirect to type.

## 6. Publish the app (important)
1. Open **Audience**. While the status is **Testing**, only people you list can sign in, up to 100, and their access expires after 7 days.
2. Click **Publish app**, confirm. The status becomes **In production**.
3. Because the app uses only `drive.file`, Google normally lets it go live without a security assessment. Users may see an "unverified app" notice until Google completes any brand check. That is normal, and it clears when the check passes.

## 7. Hand over to me
Tell me that the Google client is created, and where you stored the ID and secret. I will build the Connect Google Drive button, using a safe sign-in method (PKCE), and store the user's refresh token encrypted on their own computer.

## Checks before launch
- The consent screen shows the right name, home page, privacy and terms links.
- Sign in with a second Google account that is not yours, connect, and confirm a folder named for the app appears in that Drive.
- After removing access in https://myaccount.google.com/permissions, the app shows a clear "reconnect" message.
