# Taamim Web Adaptive Learning Lab

Standalone desktop browser lab for testing, visualizing, and verifying the production adaptive engine (`frontend/mobile/src/utils/adaptiveEngine.ts`) without adding dev-only screens to the mobile app.

## Start the lab server

From the monorepo root:

```powershell
npm run dev:adaptive-lab
```

Then open `http://127.0.0.1:8766` in a desktop browser.

Optional port override:

```powershell
node frontend/adaptive-lab/server.mjs --port 8767
```

## TypeScript check

```powershell
npm run check:adaptive-lab
```
