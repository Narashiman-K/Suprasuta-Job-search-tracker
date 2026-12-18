# Register the OneDrive app (for the developer, one time)

This is for the person publishing Suprasuta Job Search & Tracker. Users never do this. You create the app identity that lets any user press "Connect OneDrive" and give the app access to **its own app folder only** (`Apps/Suprasuta Job Search` in their OneDrive). No client secret is needed because the helper is a desktop app.

Time: about 20 minutes.

## 1. Open app registrations
1. Go to https://entra.microsoft.com (or https://portal.azure.com and search **Microsoft Entra ID**). Sign in with the Microsoft account that will own the app. A free Azure or Microsoft 365 developer tenant is enough.
2. Left menu, **Entra ID** (or **Identity**), **App registrations**, **+ New registration**.

## 2. Register
1. **Name**: `Suprasuta Job Search & Tracker`.
2. **Supported account types**: choose **Accounts in any organizational directory (Any Microsoft Entra ID tenant, Multitenant) and personal Microsoft accounts (such as Skype, Xbox)**. This is what lets both work and personal OneDrive users sign in.
3. **Redirect URI**: in the first box choose **Public client/native (mobile & desktop)**. Type `http://localhost`. (The helper uses a local port; Microsoft accepts any port for `http://localhost`.)
4. Click **Register**.
5. On the overview page, copy the **Application (client) ID**. You do not need the tenant ID or any secret.

## 3. Allow the desktop sign-in flow
1. Left menu, **Authentication**.
2. Scroll to **Advanced settings**, set **Allow public client flows** to **Yes**.
3. Click **Save**.

## 4. Permissions
1. Left menu, **API permissions**, **+ Add a permission**, **Microsoft Graph**, **Delegated permissions**.
2. Tick: `Files.ReadWrite.AppFolder`, `offline_access`, and `User.Read` (usually already present).
3. Click **Add permissions**. Do not add `Files.ReadWrite.All`: the app must not see the rest of a user's OneDrive.
4. You do not need to click "Grant admin consent". Users consent for themselves when they connect. Some company tenants block this; those users need their admin to approve the app, and the app will tell them so.

## 5. Branding (recommended)
1. Left menu, **Branding & properties**.
2. **Home page URL**: `https://jobs.suprasuta.in`. **Terms of service URL**: `https://jobs.suprasuta.in/terms`. **Privacy statement URL**: `https://jobs.suprasuta.in/privacy`. Add a logo if you have one. **Save**.
3. Optional: verify your publisher domain (`suprasuta.in`) in the same page so the sign-in screen shows a verified name. This can need a Microsoft Partner Network ID; skip it at first.

## 6. Hand over to me
Give me the **Application (client) ID** (it is not secret, so you may paste it in chat). Store nothing else. I will build the Connect OneDrive button with the safe desktop sign-in method (PKCE) and keep the user's refresh token encrypted on their own computer.

## Checks before launch
- Sign in with a personal Microsoft account and a work account, connect, and confirm the folder `Apps/Suprasuta Job Search` appears in OneDrive.
- Remove access at https://account.microsoft.com/privacy/app-access and confirm the app asks the user to reconnect.
