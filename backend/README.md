# WarmPaws Backend Foundation (Phase 2.1)

This folder defines the serverless AWS infrastructure for **WarmPaws** using **AWS SAM (Serverless Application Model)**.

> **Status:** Foundation only. No resources have been deployed to AWS, and the frontend still runs in `VITE_DATA_MODE=mock` mode. Do **not** deploy until you have reviewed parameters and costs in your own AWS account.

---

## 1. What each AWS resource does

| Resource | Type | Purpose |
| --- | --- | --- |
| **ShelterUserPool** | Amazon Cognito User Pool | Email-based sign-in and verification for shelter personnel. Enforces strong passwords (min 12 chars, upper/lower/number/symbol) and optional TOTP MFA (ready to require later). |
| **ShelterUserPoolClient** | Cognito App Client | Browser-safe public client (`GenerateSecret: false`) using SRP authentication (`ALLOW_USER_SRP_AUTH`) and refresh tokens. |
| **VerifiedSheltersGroup** | Cognito User Pool Group | Only members placed here by an approver workflow will be allowed to call protected shelter APIs in later phases. |
| **PlatformApproversGroup** | Cognito User Pool Group | Reviewers allowed to approve or suspend shelter organisations. |
| **WarmPawsApi** | Amazon API Gateway (HTTP API) | Single HTTPS entry point with configurable CORS (no `*` wildcards), basic throttling, JSON access logs, and a Cognito JWT authorizer ready for protected routes. |
| **HealthCheckFunction** | AWS Lambda (`nodejs22.x`, `arm64`) | Initial public `GET /health` endpoint confirming API availability. Uses its own least-privilege IAM role scoped strictly to its CloudWatch Log Group. |
| **ReportsTable** | Amazon DynamoDB | Stores rescue report metadata, server-derived urgency scores, hashed tracking tokens, private S3 image keys, and shelter-only notes. Has GSIs for priority queue (`StatusUrgencyIndex`) and shelter isolation (`ShelterUpdatedAtIndex`). |
| **SheltersTable** | Amazon DynamoDB | Stores registered shelter organisations and their `verificationStatus` (`pending` / `verified` / `suspended`). |
| **ShelterResourcesTable** | Amazon DynamoDB | Partitioned by `shelterId` + `resourceId` so each shelter only manages its own inventory. |
| **CommunityItemsTable** | Amazon DynamoDB | Stores public animal sightings, road hazards, and feeding/water stations with optional TTL auto-cleanup (`expiresAt`). |
| **AnimalPhotosBucket** | Amazon S3 | Strictly private bucket for animal photographs. Public access is blocked, HTTPS is enforced, files are encrypted at rest (`AES256`), and abandoned `uploads/pending/` files expire after 1 day. |

---

## 2. How the services communicate

```text
Public Website / Shelter Portal (React SPA)
        │
        ├── Sign in (SRP) ──────────────► Amazon Cognito (issues JWT)
        │
        └── HTTPS + optional JWT ───────► Amazon API Gateway (HTTP API)
                                                │
                                                ▼
                                          AWS Lambda (business logic)
                                           ├── Reads/writes metadata ──► Amazon DynamoDB
                                           └── Issues short-lived URLs ► Private Amazon S3
```

Passwords and AWS access keys are **never** stored in DynamoDB or placed in frontend `VITE_*` environment variables.

---

## 3. Prerequisites & installing AWS SAM CLI

You need:
1. **Node.js 22+** (already required for local TypeScript tests).
2. **Docker Desktop** (only required when running `sam local invoke` to emulate Lambda locally).
3. **AWS SAM CLI** (to validate, build, and eventually deploy `template.yaml`).

### macOS (Homebrew)
```bash
brew install aws-sam-cli
sam --version
```

### Other platforms
Follow the official installer guide: https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html

If you plan to run `sam build`, install the backend dev dependencies inside `backend/` so `esbuild` is available:
```bash
cd backend
npm install
```

---

## 4. Validate the SAM template (no AWS charges)

From the `backend/` folder:

```bash
sam validate --template template.yaml --lint
```

This checks CloudFormation/SAM syntax, references, and common misconfigurations offline.

---

## 5. Run TypeScript checks & unit tests locally (no AWS charges)

From the `backend/` folder:

```bash
npm run typecheck
npm test
```

> Note: If you haven't run `npm install` inside `backend/` yet, you can still run `node --test tests/*.test.ts` on Node 22+ and typecheck using the frontend's installed TypeScript binary: `../WarmPaws/node_modules/.bin/tsc --noEmit -p tsconfig.json`.

---

## 6. Run the health-check Lambda locally (requires Docker + SAM CLI)

```bash
cd backend
sam build --template template.yaml
sam local invoke HealthCheckFunction --event events/sample-event.json
```

You should see a `200` HTTP API JSON response with `"status": "ok"`.

---

## 7. Future deployment (do NOT run until ready)

When you are ready to deploy to your own AWS account in a later phase:

1. Configure AWS CLI credentials for your account (`aws configure` — never commit credentials to Git).
2. Copy the example config:
   ```bash
   cp samconfig.toml.example samconfig.toml
   ```
3. Review and edit `samconfig.toml` — especially `region` and `AllowedOrigin` (use your exact `https://` domain in staging/production, never `*`).
4. Build and deploy with a guided confirmation prompt:
   ```bash
   sam build
   sam deploy --guided
   ```
5. Review the CloudFormation change set before typing `y`.

---

## 8. Avoiding unexpected AWS charges

This template is designed to stay near zero cost while idle:

- **DynamoDB** uses `PAY_PER_REQUEST` (on-demand), so idle tables cost essentially nothing for reads/writes. Note: **Point-in-Time Recovery (PITR)** and stored data incur small monthly fees once data accumulates.
- **Lambda** (`arm64`, `128 MB`) bills only per request and millisecond executed, with a generous AWS Free Tier.
- **HTTP API Gateway** bills per million requests (no idle server cost).
- **S3** expires abandoned `uploads/pending/` files after **1 day**, aborts incomplete multipart uploads after **1 day**, and expires noncurrent versions after **30 days**.
- **CloudWatch Logs** automatically expire after `LogRetentionDays` (default **30 days**).
- **Cognito** includes a free tier for monthly active users on Essentials/standard tiers; double-check current pricing in your AWS region before enabling paid add-ons.

**Practical tip:** Set an **AWS Budgets** billing alert (for example, \$5/month) in the AWS Billing console *before* deploying any stack.

---

## 9. Cleaning up deployed resources safely

If you later deploy a development stack and want to remove it:

1. **Empty the S3 photo bucket first** (CloudFormation cannot delete a non-empty bucket). Double-check you are targeting the dev bucket name:
   ```bash
   aws s3 rm s3://<your-dev-photos-bucket-name> --recursive
   ```
2. **Delete the stack using SAM:**
   ```bash
   sam delete --stack-name warmpaws-backend-dev
   ```
3. Confirm deletion in the AWS CloudFormation console (and verify no leftover S3 buckets, log groups, or DynamoDB tables remain).

> For **production** stacks, DynamoDB `DeletionProtectionEnabled` and Cognito `DeletionProtection` are automatically turned on when `EnvironmentName=production` to prevent accidental deletion.

---

## 10. Known security work still pending (Phase 2.2+)

Defining infrastructure alone does **not** solve the Phase 2 audit findings. Upcoming milestones must implement:

1. **Organisation verification API & workflow** (moving approved organisations into `verified_shelters` and updating `SheltersTable.verificationStatus`).
2. **Server-side authorization in every protected Lambda** (checking Cognito groups, verified status, and `shelterId` scoping — never trusting frontend claims or client-only route guards).
3. **Presigned S3 upload/download APIs** (MIME/magic-byte validation, file size cap, EXIF stripping, copy from `uploads/pending/` to `reports/`).
4. **Server-derived urgency scoring & unguessable tracking tokens** (storing only `trackingTokenHash` in DynamoDB and projecting `PublicReportView` on public tracking routes).
5. **Frontend Cognito & API adapter migration** (replacing `localStorage`/demo session storage behind `VITE_DATA_MODE=aws`).
6. **Production hardening** (enforcing `MfaConfiguration: ON`, WAF/rate limiting, and `DeletionPolicy: Retain` on production stateful resources).
