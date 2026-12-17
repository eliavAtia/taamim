# Ta'amim | טעמים

A mobile learning platform for Moroccan Hebrew biblical cantillation. The project combines interactive exercises, audio signal processing and melody comparison to help learners practise traditional Torah reading.

**Status:** Work in progress / academic portfolio project. Audio recognition and feedback are under active development.

## What the project explores

- A Hebrew-first, right-to-left learning experience with structured lessons and voice practice.
- Pitch extraction, relative pitch normalization and Dynamic Time Warping (DTW) for comparing recorded melodies.
- Feedback on pitch and timing, with tests for noise, incorrect melodies and natural tempo variations.
- A mobile client, backend API, and dedicated Python audio-processing service.
- Gamification, user progress and reference recordings.

## Architecture

```mermaid
flowchart LR
  M["Mobile · React Native / Expo"] --> A["API · NestJS"]
  A --> P["PostgreSQL"]
  A --> R["Redis"]
  A --> D["Audio engine · FastAPI / Python"]
  D --> S["Pitch extraction / normalization / DTW"]
```

| Path | Responsibility |
| --- | --- |
| `frontend/mobile` | Mobile UI, lessons and audio interaction |
| `backend/api` | NestJS API, authentication, progress and audio integration |
| `backend/audio-engine` | Python digital signal processing and melody matching |
| `packages/shared-types` | Shared TypeScript contracts |
| `verification` | UI screenshots and design verification |

## Screens

<p>
  <img src="verification/learning-path-2-of-3.jpg" alt="Learning path" width="230" />
  <img src="verification/cantillation-exercise.jpg" alt="Cantillation exercise" width="230" />
  <img src="verification/recording.jpg" alt="Voice recording exercise" width="230" />
</p>

## Local development

Prerequisites: Node.js and npm compatible with the Expo version in the workspace, Python 3.11, Docker with Compose, and a supported mobile simulator or device.

From the repository root:

```bash
cp .env.example .env
cp .env.example backend/api/.env
npm ci
docker compose up -d
npm run build:types
npm run prisma:generate
npm run prisma:migrate
```

On Windows, use `Copy-Item` instead of `cp` if needed. Configure matching database settings in both environment files, replace example secrets, and keep actual credentials out of Git.

Run the API:

```bash
npm run dev:api
```

In a separate terminal, start the audio engine:

```bash
cd backend/audio-engine
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn main:app --reload --port 8000
```

In another terminal, from the root:

```bash
npm run dev:mobile
```

Configure the mobile API address for your local network as appropriate. The API and audio service are intended to run locally on ports 4000 and 8000 respectively (subject to environment configuration). Reference recordings may require additional setup and permission to use.

## Testing

```bash
npm run test:api
npm run test:mobile
cd backend/audio-engine
python -m pytest
```

Run the Python tests with the audio environment activated. The repository contains backend, mobile component and DSP unit tests. This README does not claim a verified end-to-end deployment or measured recognition accuracy.

## Technical focus

The matcher works with relative pitch rather than absolute voice pitch, and uses timing-aware melody comparison. DTW is a signal-processing / sequence alignment method, not a trained neural network. The current project is a foundation for further experiments in automatic recognition.

## Author

Eliav Atia — B.Sc. Computer Science student. This project is part of my personal software portfolio.

Reference audio and third-party assets remain subject to their respective permissions.
