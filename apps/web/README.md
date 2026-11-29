# Goal Tracker web dashboard

Static Next.js (App Router) household dashboard. Served from S3 + CloudFront after `next build` writes `out/`.

## Environment

Copy the example file and adjust values:

```bash
cp .env.example .env.local
```

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | HTTP API base URL (CDK output `ApiUrl`, no trailing slash) |
| `NEXT_PUBLIC_USER_POOL_ID` | Cognito user pool id |
| `NEXT_PUBLIC_USER_POOL_CLIENT_ID` | Public app client id (no secret) |
| `NEXT_PUBLIC_USE_MOCK_DATA` | `"true"` for in-memory data and no Cognito |

## Local development (mock data)

No AWS credentials required.

```bash
NEXT_PUBLIC_USE_MOCK_DATA=true pnpm --filter @goal-tracker/web dev
```

Open [http://localhost:3000](http://localhost:3000). The header shows **Mock Data Mode**. You can add, edit, and delete goals; toggle the sample missing-deposit alert; and use the what-if panel against shared projection math.

## Local development (live AWS API)

After `cdk deploy`, read stack outputs (`ApiUrl`, `UserPoolId`, `UserPoolClientId`). Set `NEXT_PUBLIC_USE_MOCK_DATA=false` and fill the Cognito and API variables in `.env.local`.

First-time partner login uses a temporary password from `admin-create-user`; the UI will prompt for a permanent password (`NEW_PASSWORD_REQUIRED`).

```bash
pnpm --filter @goal-tracker/web dev
```

## Production static build and deploy

From the repo root:

```bash
pnpm --filter @goal-tracker/web build
```

Confirm `apps/web/out/index.html` exists, then sync to the web bucket and invalidate CloudFront (replace placeholders from stack outputs `WebBucketName` and the distribution id):

```bash
aws s3 sync apps/web/out s3://<WebBucketName> --delete
aws cloudfront create-invalidation --distribution-id <DistId> --paths "/*"
```

## Tests

```bash
pnpm --filter @goal-tracker/web test
```

Root `pnpm test` also includes `apps/web/test/**/*.test.ts`.