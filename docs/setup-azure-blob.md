# Set up Azure Blob Storage for Suprasuta Job Search & Tracker

You will create a private storage space in your own Azure account, then give the app a limited-access link to it. Time: about 15 minutes. Cost: a few pence a month for text files (Azure's free account covers it).

## 1. Create the storage account
1. Go to https://portal.azure.com and sign in. If you have no account, choose **Start free** and follow the sign-up.
2. In the search bar at the top, type **Storage accounts** and open it.
3. Click **+ Create**.
4. **Subscription**: pick yours (usually the only one).
5. **Resource group**: click **Create new**, type `suprasuta-jobs`, click OK.
6. **Storage account name**: 3 to 24 characters, lowercase letters and numbers only, and it must be unique worldwide. Example: `jobsearchyourname2026`.
7. **Region**: the one closest to you (for India, Central India).
8. **Primary service**: Azure Blob Storage. **Performance**: Standard. **Redundancy**: Locally-redundant storage (LRS).
9. Click **Review + create**, wait for "Validation passed", then **Create**. When it says "Your deployment is complete", click **Go to resource**.

## 2. Create a private container
1. In the left menu, under **Data storage**, click **Containers**.
2. Click **+ Container**.
3. **Name**: `jobsearch`. **Anonymous access level**: leave as **Private (no anonymous access)**.
4. Click **Create**.

## 3. Make the access link (a SAS URL)
1. Click the `jobsearch` container to open it.
2. In its left menu, under **Settings**, click **Shared access tokens**.
3. **Signing method**: Account key.
4. **Permissions**: tick **Read, Add, Create, Write, Delete, List**. Leave the others unticked.
5. **Start**: leave as now. **Expiry**: pick a date one year ahead (the link stops working then, which is a safety feature).
6. **Allowed protocols**: HTTPS only.
7. Click **Generate SAS token and URL**.
8. Copy the **Blob SAS URL** (the long one that starts with `https://` and contains `sig=`). Do not share it with anyone: it is the key to this container.

## 4. Use it in the app
1. In the app, choose **New profile**, set the storage type to **Azure Blob Storage**.
2. Paste the Blob SAS URL, choose a passphrase, and click **Create and test**.
3. The app writes a small test file, reads it back and deletes it. If it says "Access was refused", check the permissions in step 3.4 and the expiry date.

## Later
- **Renewing**: before the expiry date, make a new SAS URL the same way, then create a new profile in the app that points to the same container. Your files are still there.
- **Revoking**: in the portal, open the container, then **Shared access tokens**, and generate a new one, or rotate the storage account keys under **Security + networking, Access keys**. Old links stop working.
- **Deleting everything**: delete the `suprasuta-jobs` resource group.
