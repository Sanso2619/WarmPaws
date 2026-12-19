# WarmPaws — Manual AWS Setup Guide

WarmPaws currently runs as a **working frontend MVP** using clearly labelled **simulated demo data** (`VITE_DATA_MODE=mock`).  
No AWS resources have been fabricated or claimed as deployed in this repository. No secrets or AWS credentials live in frontend code.

Use this guide to provision and verify each planned AWS integration when ready.

---

## 1. AWS Amplify Hosting (Ready via `amplify.yml`)

- The repository root contains `amplify.yml` configured for the nested app root (`appRoot: WarmPaws`).
- Connect the Git repository in **AWS Amplify Hosting** and select your branch.
- Amplify runs `npm ci` and `npm run build` inside `WarmPaws/` and publishes `WarmPaws/dist`.
- Add SPA rewrite rule in Amplify (**Rewrites and redirects**) so client-side routes (`/citizen`, `/volunteer`, `/protect`, `/admin`) resolve cleanly:
  - Source: `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|svg|txt|woff2|webp|json|glb)$)([^.]+$)/>`
  - Target: `/index.html`
  - Type: `200 (Rewrite)`
- Configure public environment variables in Amplify (never secrets):
  - `VITE_DATA_MODE=mock` (switch to `aws` only after API Gateway is deployed and tested)
  - `VITE_API_BASE_URL`
  - `VITE_MAP_TILE_URL`
  - `VITE_MAP_TILE_ATTRIBUTION`

---

## 2. API Gateway + Lambda

Create an HTTP API in **Amazon API Gateway** backed by Node.js/TypeScript Lambda functions (CORS restricted to your Amplify domain and `http://localhost:5173`):

Suggested endpoints matching the frontend domain model (`WarmPaws/src/services/types.ts`):
- `GET /reports` & `POST /reports`
- `PATCH /reports/{id}/status`
- `GET /volunteers` & `PATCH /volunteers/{id}`
- `GET /sightings` & `POST /sightings`
- `GET /hazards` & `POST /hazards`
- `GET /risk/neighbourhoods`
- `POST /uploads/presign` (returns a short-lived S3 PUT URL for photographs)
- `POST /species/suggest` (calls Amazon Bedrock from Lambda)
- `POST /guidance/speak` (calls Amazon Polly from Lambda and returns an audio URL or stream)

Once deployed, set `VITE_DATA_MODE=aws` and `VITE_API_BASE_URL=https://<api-id>.execute-api.<region>.amazonaws.com/<stage>` in `WarmPaws/.env`.

---

## 3. Amazon DynamoDB

Create single-table or scoped pay-per-request (`PAY_PER_REQUEST`) tables:
- `warmpaws-reports` (PK: `id`, GSI on `neighbourhood` + `status`)
- `warmpaws-volunteers` (PK: `id`, GSI on `availability`)
- `warmpaws-sightings` (PK: `id`)
- `warmpaws-hazards` (PK: `id`)
- `warmpaws-risk-snapshots` (PK: `neighbourhoodId`, SK: `computedAt`)

---

## 4. Amazon S3 (Rescue Photographs)

- Create a private bucket (Block All Public Access = **ON**).
- Configure CORS allowing `PUT` from your frontend origin only.
- Issue short-lived (60–120s) presigned PUT URLs from Lambda with strict `Content-Type` (`image/jpeg`, `image/png`, `image/webp`) and max size validation.
- Store only the S3 object key in DynamoDB; never store photos in `localStorage`.

---

## 5. Amazon Bedrock (Optional AI-Assisted Species Suggestions)

- Request model access in **Amazon Bedrock** (e.g. a vision-capable model available in your chosen region such as `ap-south-1`).
- Invoke Bedrock **strictly from Lambda** (never from browser code).
- Keep the **human confirmation checkbox** mandatory on `/citizen` before creating an alert.

---

## 6. Amazon Location Service (Maps & Geocoding)

- Create a Map resource in **Amazon Location Service** with a restricted API key (domain-restricted via HTTP referer for the public map tile style URL).
- Set `VITE_MAP_TILE_URL` in `WarmPaws/.env` to your style tile endpoint and update `VITE_MAP_TILE_ATTRIBUTION` as required by the style provider.

---

## 7. Amazon SNS (Volunteer Alerts)

- Create an SNS topic (`warmpaws-critical-alerts`) with opt-in SMS/email subscriptions for test recipients.
- Trigger `Publish` from Lambda only when a human-confirmed report meets `critical` or `high` urgency thresholds.

---

## 8. Amazon EventBridge (Scheduled Risk Recalculation)

- Create a scheduled EventBridge rule (e.g. `rate(30 minutes)`) invoking a Lambda that ports the exact pure formula from `WarmPaws/src/services/riskEngine.ts` (`calculateNeighbourhoodRisk`).
- Write computed snapshots to `warmpaws-risk-snapshots` so `/admin` displays audited historical risk scores.

---

## 9. Amazon Polly (Spoken Safety Guidance)

- Expose `POST /guidance/speak` from Lambda calling `SynthesizeSpeechCommand` (for example `VoiceId: 'Kajal'` or `'Aditi'` for Indian English clarity) on the reviewed text from `WarmPaws/src/services/safetyGuidance.ts`.
- Return a short-lived presigned S3 MP3 URL or base64 audio stream to replace the browser `speechSynthesis` preview in `WarmPaws/src/services/speech.ts`.

---

## Optional Realistic 3D Animal Model Swap

The landing page currently renders a procedural sculpted canine silhouette (`WarmPaws/src/components/story/StrayAnimalMesh.tsx`) with procedural fur-direction/bump textures, subtle breathing, head lift, and visible cold breath vapor puffs.

To drop in a licensed realistic rigged `.glb` model later (e.g., CC0 or purchased asset with verified license):
1. Place it at `WarmPaws/public/models/stray-dog.glb`.
2. Load it with `useGLTF('/models/stray-dog.glb')` inside a `<Suspense>` boundary in `StrayAnimalMesh.tsx` while keeping the `noseAnchorRef` breath vapor pool aligned with the muzzle bone.
