# 30 Seconds

Free tool: drop in a video, get five scores out of 100 for its first 30 seconds, with fixes.

**How it works.** The browser samples 11 frames, measures loudness and (optionally) transcribes the first 30 seconds with Whisper running locally. Only those frames and numbers go to `/api/analyze`, which asks Claude for the scores. The video file never leaves the viewer's device.

## Deploy (about 10 minutes)
1. Put this folder in a GitHub repo.
2. Import it at vercel.com/new (framework preset: Other).
3. Add the environment variable `ANTHROPIC_API_KEY` (from console.anthropic.com), then deploy.
4. Add your own domain in Vercel settings.

## Run locally
`npm i -g vercel`, copy `.env.example` to `.env.local`, then `vercel dev`.

## Before you promote it
- **Cost:** each analysis sends about 11 images and costs roughly a few cents. Set a monthly spend limit in the Anthropic console.
- **Abuse:** the limiter is in memory (8 analyses per IP per hour) and resets when the function restarts. For strict limits, use Upstash Redis or Vercel KV.
- **Speech model:** the first analysis downloads a ~40 MB Whisper model. If it fails, scoring still runs without a transcript.
