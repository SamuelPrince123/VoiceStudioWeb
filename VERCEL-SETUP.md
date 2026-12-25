# Use Vercel instead of Cloudflare

This optional service keeps the existing GitHub Pages website. It runs the API on Vercel. Use the Vercel Hobby plan only for eligible personal, non-commercial use. Check current [Hobby terms](https://vercel.com/docs/plans/hobby). Usage limits apply.

## 1. Add the update to your existing project

Extract the update ZIP. Copy its contents into your existing VoiceStudioWeb folder, alongside the existing web and worker folders. Allow replacement of web/index.html and web/app.js. Keep your existing worker/wrangler.toml.

In PowerShell opened in that existing project folder, run one line at a time.

```powershell
git add web vercel-service VERCEL-SETUP.md
git commit -m "Add Vercel voice service"
git push
```

## 2. Create the Vercel project

1. Open [Vercel signup](https://vercel.com/signup) and choose GitHub.
2. After signing in, open [Add New Project](https://vercel.com/new).
3. Import SamuelPrince123/VoiceStudioWeb. Grant access to this repository if asked.
4. In the import settings set **Root Directory** to `vercel-service`. Leave Framework Preset as Other.
5. Add the environment variables below before deploying. Keep the Fish key out of GitHub and chat.

| Name | Value |
| --- | --- |
| ALLOWED_ORIGIN | https://samuelprince123.github.io |
| FISH_API_KEY | Your Fish Audio API key |
| APP_ACCESS_CODE | A private random code you choose |

Generate an access code in PowerShell with `[guid]::NewGuid().ToString("N")`. Save it privately so you can enter it on the website. The app remembers it on your personal device if you select the checkbox.

6. Select **Deploy**. After it succeeds, copy the production address ending in `vercel.app`.

## 3. Connect the website

1. Open [Voice Studio](https://samuelprince123.github.io/VoiceStudioWeb/) after the GitHub Pages update succeeds.
2. Under Connection settings enter the Vercel address and your APP_ACCESS_CODE. Select Remember this connection on this device and Test connection.
3. Upload a 10–60 second voice recording, type its exact transcript, add your script, and generate.

The Vercel function has a 4.5 MB default request limit. The website converts recordings to mono WAV and limits the voice sample to 60 seconds and consent recordings to 20 seconds.

## Optional backup

The backup is off by default. Only enable it after confirming your Murf workspace has free usage and paid usage is disabled. Add MURF_API_KEY and MURF_FREE_TRIAL_ONLY=true in the Vercel project environment variables, then redeploy. Follow the backup instructions in the website and create a Murf clone. The app cannot verify billing settings. Voices may sound different across providers.

## References

- [Vercel Node.js functions](https://vercel.com/docs/functions/runtimes/node-js)
- [Vercel function limits](https://vercel.com/docs/functions/limitations)
- [Vercel GitHub deployments](https://vercel.com/docs/git/vercel-for-github)
