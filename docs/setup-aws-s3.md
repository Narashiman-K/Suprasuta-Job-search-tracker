# Set up AWS S3 for Suprasuta Job Search & Tracker

You will create a private bucket and a user that can reach only that bucket. Time: about 20 minutes. Cost: a few pence a month for text files.

## 1. Create the bucket
1. Sign in at https://console.aws.amazon.com (create a free account first if needed).
2. In the top bar, pick a **Region** near you (for India, **Asia Pacific (Mumbai) ap-south-1**). Remember it.
3. Search for **S3**, open it, and click **Create bucket**.
4. **Bucket name**: lowercase letters, numbers and hyphens, unique worldwide. Example: `jobsearch-yourname-2026`. Avoid dots.
5. Leave **Block all public access** ticked.
6. Click **Create bucket**.

## 2. Make a policy that allows only this bucket
1. Search for **IAM**, open it. In the left menu click **Policies**, then **Create policy**.
2. Click the **JSON** tab and paste this, replacing both `YOUR-BUCKET` with your bucket name:
```
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": ["s3:ListBucket"], "Resource": "arn:aws:s3:::YOUR-BUCKET" },
    { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], "Resource": "arn:aws:s3:::YOUR-BUCKET/*" }
  ]
}
```
3. Click **Next**, name it `suprasuta-jobsearch-bucket`, click **Create policy**.

## 3. Make the user and its key
1. In IAM, click **Users**, then **Create user**. Name: `suprasuta-jobsearch`. Do **not** tick console access. Click **Next**.
2. Choose **Attach policies directly**, search for `suprasuta-jobsearch-bucket`, tick it, click **Next**, then **Create user**.
3. Click the new user, open the **Security credentials** tab, scroll to **Access keys**, click **Create access key**.
4. Choose **Application running outside AWS**, click **Next**, then **Create access key**.
5. Copy the **Access key ID** and the **Secret access key**. The secret is shown only once. Do not share either.

## 4. Use it in the app
1. In the app, choose **New profile**, storage type **AWS S3**.
2. Fill in the bucket name, region (for example `ap-south-1`), access key ID and secret. The folder field is optional.
3. Choose a passphrase and click **Create and test**.

## Later
- **Revoke**: in IAM, open the user, **Security credentials**, and make the key inactive or delete it.
- **Cost control**: in **Billing**, set a budget alert for a small amount.
- **Deleting everything**: empty and delete the bucket, then delete the user and policy.
