# WarmPaws 🐾

**A winter animal rescue and community safety platform built to turn animal sightings into actionable rescue efforts.**

WarmPaws connects citizens with verified animal shelters through a technology-driven rescue coordination platform. It enables people to report vulnerable animals, assess rescue urgency, access immediate safety guidance, and track cases, while providing shelters with tools to manage incoming requests and coordinate rescue operations.

**Live Application:** [warmpaws.amplify.app](https://warmpaws.amplify.app)

---

## The Problem

During winter, stray and vulnerable animals are exposed to extreme cold, injuries, dehydration and unsafe urban environments. Although people may notice animals in distress, getting that information to the right rescuers quickly can be difficult.

WarmPaws aims to bridge this gap by combining structured rescue reporting, condition-based prioritisation, shelter coordination and community-driven protection in one platform.

## Key Features

### 1. Citizen Rescue Reporting
- Account-free animal rescue reporting.
- Secure animal photo uploads using presigned S3 URLs.
- Local species suggestions based on report text and filenames, with user confirmation.
- Structured assessment of observed conditions, including injuries, shivering, dehydration and exposure.
- Contextual safety and first-aid guidance.

### 2. Condition-Based Rescue Prioritisation
- Rule-based urgency calculation using animal conditions and environmental factors.
- Considers temperature, wind speed and observed symptoms.
- Categorises reports into Low, Moderate, High and Critical priority levels.
- Performs authoritative urgency calculation on the backend.

### 3. Secure Rescue Tracking
- Unique case IDs and secret tracking tokens.
- Public report tracking without account registration.
- Hashed token storage and secure request-header verification.

### 4. Shelter Management Portal
- Shelter registration with email OTP verification and automatic activation.
- Cognito-authenticated shelter access.
- Dedicated dashboard for incoming and assigned rescue cases.
- Case acceptance, rejection and status management.
- Responder details, internal notes and rescue outcomes.

### 5. Shelter Resources and Area Insights
- Shelter inventory management with conditional updates.
- Protection against conflicting inventory modifications and negative stock.
- Aggregated rescue activity across 7, 30 and 90-day periods.
- Rule-based insights into recurring hazards and resource shortages.

### 6. Community and Driver Safety
- Community sightings, hazards and feeding or water stations.
- Moderation workflows for community submissions.
- Vehicle safety checklist to help protect animals sheltering around parked vehicles.
- Interactive maps using Leaflet and OpenStreetMap.

## Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite |
| Styling | Tailwind CSS 4 |
| Routing | React Router |
| 3D Experience | Three.js, React Three Fiber, Drei, GSAP |
| Maps | Leaflet, React Leaflet, OpenStreetMap |
| Authentication | Amazon Cognito |
| API Layer | Amazon API Gateway HTTP API |
| Serverless Compute | AWS Lambda (Node.js 22, ARM64) |
| Database | Amazon DynamoDB |
| Object Storage | Amazon S3 |
| Image Processing | Sharp |
| Notifications | Amazon SES v2 |
| Infrastructure | AWS SAM, CloudFormation |
| Hosting | AWS Amplify |
| Testing | Vitest |

## System Architecture

WarmPaws follows a serverless architecture on AWS. The frontend communicates with API Gateway, which routes requests to specialised Lambda functions. DynamoDB stores application data, while S3 handles private animal photo storage and processing.

```mermaid
flowchart TD
    A[Citizens] --> F[React Web Application]
    B[Verified Shelters] --> F
    F --> C[Amazon API Gateway]
    F --> D[Amazon Cognito]
    C --> E[AWS Lambda Functions]
    E --> G[(Amazon DynamoDB)]
    E --> H[(Private Amazon S3)]
    H --> I[Photo Processing Lambda]
    I --> H
    E --> J[Notification Lambda]
    J --> K[Amazon SES]
    F --> L[AWS Amplify]
```

### Backend Services

The backend contains 12 Lambda functions organised around these responsibilities:

- **Public services:** Health checks, rescue report creation, secure tracking, photo upload authorisation and community items.
- **Shelter services:** Shelter profiles, rescue case management, resource inventory and area insights.
- **Administrative services:** Shelter administration and verification workflows.
- **Internal services:** Image processing and asynchronous email notifications.

## Security and Privacy

Security is built into the application across authentication, data access and image handling.

- Cognito authentication with verified shelter email and group-based authorisation.
- Server-side shelter ownership validation and suspended-account checks.
- 256-bit secret tracking tokens stored as SHA-256 hashes.
- Private S3 bucket with encryption, blocked public access and HTTPS-only access.
- Image signature and content validation before processing.
- Sharp-based image re-encoding, resizing and removal of EXIF and location metadata.
- API throttling, input validation and least-privilege IAM permissions.

## Project Structure

```text
WarmPaws/
│
├── WarmPaws/                 # React frontend
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── services/
│   │   └── hooks/
│   ├── public/
│   └── package.json
│
├── backend/                  # AWS serverless backend
│   ├── src/
│   │   ├── functions/
│   │   └── shared/
│   ├── template.yaml
│   ├── Makefile
│   └── package.json
│
├── docs/
│   └── AWS_SETUP.md
│
├── amplify.yml
└── README.md
```

## Getting Started

### Prerequisites

- Node.js 22 or later
- npm
- AWS CLI
- AWS SAM CLI
- Docker for container-based SAM builds
- AWS account for backend deployment

### 1. Clone the repository

```bash
git clone <YOUR_REPOSITORY_URL>
cd WarmPaws
```

### 2. Frontend setup

```bash
cd WarmPaws
npm install
```

Create a `.env` file using `.env.example` as a reference.

Configure the required environment variables:

```env
VITE_API_BASE_URL=
VITE_COGNITO_REGION=
VITE_COGNITO_USER_POOL_ID=
VITE_COGNITO_APP_CLIENT_ID=
```

Start the development server:

```bash
npm run dev
```

### 3. Backend setup

```bash
cd ../backend
npm install
aws configure
```

Configure the required AWS resource parameters in the SAM configuration and template.

Validate and build:

```bash
sam validate --template template.yaml --lint
sam build --use-container --template template.yaml
```

Deploy:

```bash
sam deploy --config-file samconfig.toml
```

For additional AWS configuration details, refer to [`docs/AWS_SETUP.md`](docs/AWS_SETUP.md).

## Testing

**Frontend**

```bash
npx tsc -b --noEmit
npm run lint
npm test
npm run build
```

**Backend**

```bash
npm run typecheck
npm test
```

## Current Limitations

- Species suggestions use local keyword heuristics rather than AI-based image recognition.
- Urgency scoring is rule-based and is not a medically validated assessment.
- Environmental inputs are manually provided; live weather integration is not yet available.
- Area insights are rule-based aggregations, not predictive forecasts.
- Voice guidance uses browser speech synthesis rather than Amazon Polly.
- Email notifications depend on Amazon SES configuration.
- Community moderation and platform administration have backend APIs but do not yet have complete dedicated frontend interfaces.

## Future Scope

- Image-based animal species recognition.
- Live weather integration and location-aware cold-risk assessments.
- Predictive rescue-demand and resource insights.
- Real-time rescue coordination and notifications.
- Dedicated moderation and administration dashboards.
- Automated end-to-end testing and CI/CD integration.

---

*WarmPaws — Making animal rescue more accessible, coordinated and actionable.* 🐾
