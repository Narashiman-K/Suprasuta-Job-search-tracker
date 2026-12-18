# Set up Google Cloud Storage for Suprasuta Job Search & Tracker

The app talks to Google Cloud Storage through its S3-compatible interface using an "HMAC key". Time: about 25 minutes. Cost: pence a month (Google Cloud needs a billing account, but a few text files fall inside the free tier).

## 1. Project and billing
1. Go to https://console.cloud.google.com and sign in.
2. Click the project picker at the top, then **New project**. Name: `suprasuta-jobsearch`. Click **Create**, then select it.
3. If asked, open **Billing** and link a billing account (a card is needed; the free tier applies).

## 2. Create the bucket
1. Open the menu (three lines), then **Cloud Storage**, then **Buckets**, then **Create**.
2. **Name**: unique worldwide, for example `jobsearch-yourname-2026`. Click **Continue**.
3. **Location type**: Region. Pick one near you (for India, `asia-south1` Mumbai). Click **Continue**.
4. **Storage class**: Standard. **Access control**: Uniform. Keep **Enforce public access prevention** ticked. Click **Create**. If a pop-up appears about public access prevention, confirm.

## 3. Create a service account that can reach only this bucket
1. Menu, **IAM & Admin**, **Service accounts**, **Create service account**. Name: `jobsearch-app`. Click **Create and continue**, skip the optional role steps, click **Done**. Copy its email address (it ends `@...iam.gserviceaccount.com`).
2. Go back to **Cloud Storage, Buckets**, click your bucket, open the **Permissions** tab, click **Grant access**.
3. **New principals**: paste the service account email. **Role**: **Storage Object Admin**. Click **Save**.

## 4. Create the HMAC key
1. In **Cloud Storage**, click **Settings** in the left menu, then the **Interoperability** tab.
2. Under **Access keys for service accounts**, click **Create a key for a service account**, choose `jobsearch-app`, click **Create key**.
3. Copy the **Access key** and the **Secret**. The secret is shown only once. Do not share them.
4. If you see an error that HMAC keys are blocked, your organisation has a policy against them. A personal Google account does not have this problem.

## 5. Use it in the app
1. In the app, choose **New profile**, storage type **Google Cloud Storage**.
2. Fill in the bucket name, the access key and the secret. The folder field is optional.
3. Choose a passphrase and click **Create and test**.

## Later
- **Revoke**: in **Interoperability**, set the key to inactive or delete it.
- **Deleting everything**: delete the bucket, the service account and, if you made it just for this, the project.
