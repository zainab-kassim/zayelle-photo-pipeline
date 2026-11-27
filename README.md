<div align="center">

# Zayelle Photo Pipeline

**Drop in a product photo, get two optimised WebPs back.**

One Sharp resize function, three ways to run it: on your laptop, in a Next.js upload UI, and in AWS Lambda when a photo lands in S3.

![Node](https://img.shields.io/badge/Node-22-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![Sharp](https://img.shields.io/badge/Sharp-0.35-99CC00)
![AWS SAM](https://img.shields.io/badge/AWS-SAM%20%C2%B7%20Lambda%20%C2%B7%20S3-FF9900?logo=amazonaws&logoColor=white)

</div>

---

## Why

Product photos straight off a camera or phone are huge (often 3–10 MB). The Byzayelle storefront doesn't need that. This pipeline turns every original into two web-ready WebP files:

| Size    | Width   | Quality | Used for                         |
| ------- | ------- | ------- | -------------------------------- |
| `large` | 1200 px | 80      | Product page / zoom view         |
| `thumb` | 400 px  | 75      | Grids, carts, search results     |

Images are never upscaled, and EXIF orientation is respected so phone shots don't come out sideways.

## How it works

```
                        ┌──────────────────────┐
  samples/red-dress.png │                      │──▶ red-dress-large.webp  (1200w)
  ── or ── UI upload  ─▶│   src/resize.ts      │
  ── or ── S3 upload    │   Sharp → WebP ×2    │──▶ red-dress-thumb.webp  (400w)
                        └──────────────────────┘
```

The resize logic lives in **one place**, `src/resize.ts`. Everything else is a thin wrapper around it:

| Entry point               | Where it runs | Reads from            | Writes to             |
| ------------------------- | ------------- | --------------------- | --------------------- |
| `src/local.ts`            | Your laptop   | `samples/`            | `output/`             |
| `app/api/resize/route.ts` | Next.js (local) | Browser upload        | `output/` + browser   |
| `src/handler.ts`          | AWS Lambda    | Originals S3 bucket   | Processed S3 bucket   |

Because all three call the same function, a photo processed locally comes out exactly the same as one processed in Lambda.

### In the cloud

```
  aws s3 cp photo.jpg ──▶ [ Originals bucket ] ──S3 event──▶ [ ResizeFunction λ ]
                                                                     │
                                       [ Processed bucket ] ◀────────┘
                                         photo-large.webp
                                         photo-thumb.webp
```

Originals and outputs live in **separate buckets** so writing the WebPs never re-triggers the function (no infinite loop). Folder paths are kept (`dresses/red.jpg` → `dresses/red-large.webp`), and files that aren't images are skipped.

## Project structure

```
zayelle-photo-pipeline/
├── app/
│   ├── page.tsx           # Upload UI
│   ├── layout.tsx         # Fonts + metadata
│   ├── globals.css        # Grid / tech-line styling
│   └── api/resize/
│       └── route.ts       # Upload endpoint → resizeToWebp()
├── src/
│   ├── resize.ts          # Uses Sharp to generate both WebP sizes
│   ├── local.ts           # Runs the resize function on a photo from your laptop
│   └── handler.ts         # Calls the same resize function when S3 triggers Lambda
├── samples/               # Your local test photos (git-ignored)
├── output/                # Generated WebPs appear here locally (git-ignored)
├── template.yaml          # AWS SAM: two buckets + Lambda + S3 trigger
├── samconfig.toml         # Saved deploy settings (stack name, region)
├── package.json           # Dependencies and npm scripts
├── tsconfig.json          # TypeScript settings
└── .gitignore             # Keeps local photos and generated files out of Git
```

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org) 22+
- For deploying: [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html), [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html), and [Docker](https://www.docker.com/) (SAM builds inside a container)

### Install

```bash
git clone https://github.com/zainab-kassim/zayelle-photo-pipeline.git
cd zayelle-photo-pipeline
npm install
```

### 1. Run on your laptop

Put a photo in `samples/` (the default is `samples/red-dress.png`), then:

```bash
npm run local                        # uses samples/red-dress.png
npm run local -- samples/other.jpg   # or any other photo
```

The two WebPs are written to `output/`. JPG, PNG, WebP and AVIF are supported. iPhone HEIC photos aren't (the prebuilt Sharp binaries don't include the HEVC decoder), so export them as JPG first.

### 2. Run the upload UI

```bash
npm run dev
```

Open the URL Next prints (usually http://localhost:3000), drop a photo in (up to 25 MB), and hit **Run pipeline**. You get a preview, dimensions, file size and % saved for each output, plus a download link. Copies are saved to `output/` as well.

To do another photo, click **New photo**, click the **×** on the current one, or drop a new photo onto it.

The UI is a local tool and isn't hosted anywhere.

### 3. Deploy the Lambda pipeline to AWS

Byzayelle's copy runs privately as the `zayelle-photo-pipeline` stack in `ca-central-1`. To deploy your own (Docker must be running):

```bash
npm run deploy
```

This bundles `src/handler.ts` with esbuild, runs `sam build --use-container`, then `sam deploy --guided`. The guided deploy asks a few questions, pre-filled from `samconfig.toml` (stack name `zayelle-photo-pipeline`, region `ca-central-1`); change the region if you're elsewhere. After that, redeploying is just:

```bash
npm run sam:build && sam deploy
```

Then test it:

```bash
aws s3 cp samples/red-dress.png "s3://<OriginalsBucketName>/test/red dress.png"
aws s3 ls s3://<ProcessedBucketName>/test/
aws logs tail /aws/lambda/<ResizeFunctionName> --since 10m
```

The bucket and function names are printed in the deploy outputs. A 1 MB PNG comes back as `red dress-large.webp` (848×1264, 70 KB) and `red dress-thumb.webp` (400×596, 21 KB); the resize takes about 0.7 s in Lambda and uses about 170 MB of memory.

> **SAM can't find Docker?** Newer Docker Desktop versions don't create `/var/run/docker.sock`. Either turn on **Settings → Advanced → Allow the default Docker socket to be used**, or prefix the command with `DOCKER_HOST="unix://$HOME/.docker/run/docker.sock"`.

> **Why `--use-container`?** Sharp ships native binaries. Building on a Mac would install the macOS build, which crashes in Lambda. Building in the Lambda container gets the Linux arm64 binary.

## npm scripts

| Script                 | What it does                                          |
| ---------------------- | ----------------------------------------------------- |
| `npm run dev`          | Start the Next.js upload UI                           |
| `npm run local`        | Resize a photo from `samples/` into `output/`         |
| `npm run typecheck`    | Type-check everything with `tsc --noEmit`             |
| `npm run build:lambda` | Bundle `src/handler.ts` → `dist/handler.js`           |
| `npm run sam:build`    | `build:lambda` + `sam build --use-container`          |
| `npm run deploy`       | `sam:build` + `sam deploy --guided`                   |

## AWS resources

Defined in [`template.yaml`](template.yaml):

| Resource           | Type             | Notes                                                    |
| ------------------ | ---------------- | -------------------------------------------------------- |
| `OriginalsBucket`  | S3 bucket        | Private. `ObjectCreated` events trigger the function     |
| `ProcessedBucket`  | S3 bucket        | Private. Receives `*-large.webp` and `*-thumb.webp`      |
| `ResizeFunction`   | Lambda (Node 22) | arm64, 1024 MB, 30 s timeout. Read originals, write processed |

Outputs are written with `Content-Type: image/webp` and a long-lived `Cache-Control` header, ready to sit behind a CDN.

### Credentials and buckets

Cloning this repo doesn't connect you to anyone else's AWS account:

- **No keys or account IDs are in the repo.** `sam deploy` and the AWS CLI use whatever credentials you've set up locally with `aws configure` (stored in `~/.aws/`, outside the project).
- **Bucket names come from the account doing the deploy.** `template.yaml` builds them as `zayelle-originals-${AWS::AccountId}-${AWS::Region}`, so deploying creates new buckets in your own account, billed to you.
- **The Lambda reads its output bucket from an environment variable.** `handler.ts` uses `process.env.OUTPUT_BUCKET`, which the template sets to the bucket it just created. Nothing is hardcoded.
- **Both buckets block all public access.** Even with a bucket's name, nobody can read or write it without credentials for that account.
- **`.env*` files are gitignored**, so local secrets can't be committed by accident.

### Cost

At low volume this costs very little: Lambda's always-free allowance covers 1M requests per month, and WebPs are small, so S3 storage stays cheap. To remove everything:

```bash
aws s3 rm s3://<OriginalsBucketName> --recursive
aws s3 rm s3://<ProcessedBucketName> --recursive
sam delete
```

## Tech stack

- **[Sharp](https://sharp.pixelplumbing.com/)**: fast image processing on top of libvips
- **[Next.js](https://nextjs.org/)** + **React**: local upload UI and API route
- **[AWS SAM](https://aws.amazon.com/serverless/sam/)**: infrastructure as code for Lambda + S3
- **[esbuild](https://esbuild.github.io/)**: bundles the Lambda handler
- **[tsx](https://tsx.is/)**: runs TypeScript directly for local testing

---

<div align="center">
<sub>Built for Byzayelle</sub>
</div>
