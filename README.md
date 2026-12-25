# Voice Studio Web

A personal narration workspace. Upload your own recording, type its transcript, paste a script, and generate a downloadable WAV. The website runs on GitHub Pages. A separate Cloudflare Worker sends requests to the voice providers and keeps API keys out of the website.

## Before you start

- You need a GitHub account, a Cloudflare account, and a Fish Audio API key. The optional backup needs a separate Murf API workspace and key.
- Install Git and Node.js 22 or newer if they are not already installed. PowerShell is used below.
- This project downloads no voice models to your laptop. The Worker and providers process your requests online. Internet access is required.
- Fish Audio documents `s3-pro-free` at $0 under fair-use limits for testing, prototyping, and development. Availability and terms can change. It is not a promise of unlimited or commercial use. Check the [Fish pricing and limits](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits).
- Murf offers a limited free API plan and one free clone according to its [cloning documentation](https://murf.ai/api/docs/voices-styles/instant-voice-cloning). Check [Murf API plans](https://help.murf.ai/murf-api-plans-and-limits) and your account settings before enabling it. Paid workspaces can incur charges. The app cannot verify your billing plan, so leave backup disabled unless you have confirmed free-only usage and disabled paid usage.
- Generation time depends on provider load and network speed. No specific completion time is guaranteed. The progress bar measures completed sections, and the moving indicator shows an active request.

## 1. Extract the project

Right-click the ZIP in Downloads and choose **Extract All**. Open the extracted **VoiceStudioWeb** folder. You should see `web`, `worker`, and `README.md`.

In File Explorer, click the address bar, type `powershell`, and press Enter. A PowerShell window opens in that folder.

## 2. Create an empty GitHub repository

1. Open [Create a repository](https://github.com/new).
2. Name it `VoiceStudioWeb`. Choose visibility. GitHub Pages availability depends on your plan and repository visibility.
3. Leave the README, .gitignore, and license boxes unchecked. Click **Create repository**.
4. Keep the page open. Copy the HTTPS repository address shown on the page.

## 3. Set your website address

Open `worker\wrangler.toml` in Notepad. Change `ALLOWED_ORIGIN` to your GitHub website origin. For example, if your username is SamuelPrince123, use

```toml
ALLOWED_ORIGIN = "https://samuelprince123.github.io"
```

Use your own username, in lowercase. Do not add `/VoiceStudioWeb` to this setting. Save the file. Leave `MURF_FREE_TRIAL_ONLY` set to `"false"` for now.

## 4. Upload with PowerShell

In the project PowerShell window, run these lines one at a time. Replace the example repository address with the HTTPS address copied from GitHub.

```powershell
git init -b main
git add .
git commit -m "Add Voice Studio Web"
git remote add origin https://github.com/YOUR-USERNAME/VoiceStudioWeb.git
git push -u origin main
```

Git may open a browser to sign in. If Git asks for your name and email, set them using your own details, then repeat the commit.

```powershell
git config --global user.name "Your Name"
git config --global user.email "your-email@example.com"
```

Keep API keys and access codes out of GitHub. The repository contains only the app and setup files.

## 5. Turn on GitHub Pages

1. Open the repository on GitHub.
2. Click **Settings**, then **Pages**.
3. Under **Build and deployment**, choose **GitHub Actions** as the source.
4. Open **Actions**, select **Publish website**, then **Run workflow** if it has not already run.
5. After it succeeds, the Pages address will look like `https://YOUR-USERNAME.github.io/VoiceStudioWeb/`.

The page can be viewed now. Voice generation needs the private service in the next step.

## 6. Set up the private service

Create a Cloudflare account at [Cloudflare](https://dash.cloudflare.com/). Get an API key from [Fish Audio](https://fish.audio/). Check that your account can access the free model.

From the project PowerShell window run

```powershell
Set-Location worker
npm install
npx wrangler login
npx wrangler deploy
```

The login opens a browser. Authorize Wrangler for your Cloudflare account. If asked to create a workers.dev subdomain, follow the browser prompts. Deployment prints a service address ending in `.workers.dev`. Keep that address.

Set your private keys with these commands. Each command prompts you to paste its value. Do not put the values in the commands or in GitHub.

```powershell
npx wrangler secret put FISH_API_KEY
npx wrangler secret put APP_ACCESS_CODE
```

For the access code, you can generate a personal value in PowerShell with

```powershell
[guid]::NewGuid().ToString("N")
```

Copy the result into the access-code prompt and keep it somewhere private. You will enter it in the website. If asked whether to deploy the secret changes, accept. The Cloudflare dashboard also shows your Worker address.

## 7. Generate your first narration

1. Open the GitHub Pages address from step 5.
2. Open **Connection settings**. Paste the Worker address and your personal access code, then select **Test connection**.
3. Upload a clear recording of your own voice. Use 10–120 seconds, under 8 MB. WAV or MP3 works in most browsers.
4. Type the exact words you spoke in the recording. Use the audio preview to check it.
5. Paste your script, check the voice consent box, and select **Generate narration**.
6. Watch the section count and activity log. When finished, play the audio or select **Download narration**.

The access code stays in the current page memory. Enter it again after refreshing. Recordings and text are sent to the configured service when generating or setting up a backup. The project does not save recordings in GitHub or intentionally store them in the Worker.

## 8. Optional Murf backup

Backup is off by default. A backup may sound different from Fish, including within the same narration. Each completed section shows the provider used in the activity log.

1. Check that your Murf workspace is on the free plan and paid usage is disabled. If you cannot confirm this, leave backup off. The app cannot enforce your provider's billing settings.
2. Get your Murf API key. In the `worker` folder run `npx wrangler secret put MURF_API_KEY` and paste it at the prompt.
3. In `wrangler.toml`, change `MURF_FREE_TRIAL_ONLY` to `"true"` only after checking the plan. Run `npx wrangler deploy` again.
4. On the website, upload your normal voice recording. Check the voice consent box. Open **Optional backup voice service** and check the backup permission box.
5. Make a separate recording of yourself reading the displayed Murf consent sentence exactly. Murf accepts WAV, MP3, or FLAC. Use at least 24 kHz audio and keep it under 5 MB.
6. Upload that consent recording and select **Create backup from my uploaded voice**. The page checks the creation status. Once ready, the clone ID appears automatically. You can also enter an existing ID from the same Murf workspace.

Fish is tried first. When Fish returns a limit or temporary availability error, the app can switch to the configured Murf clone if you opted in. Invalid credentials and invalid requests do not trigger backup. If both services are unavailable, generation stops and any completed sections can be downloaded.

To update the website after editing files, run `Set-Location ..` if you are still in `worker`, then

```powershell
git add .
git commit -m "Update Voice Studio"
git push
```

If you changed Worker files, also run `Set-Location worker` and `npx wrangler deploy`. GitHub Pages does not deploy the Worker.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| Not connected / website not configured | The Pages origin in `wrangler.toml` must match the browser address exactly, without the repository path. Redeploy the Worker after editing it. |
| Access code was not accepted | Enter the value set with `wrangler secret put APP_ACCESS_CODE`. Set it again if you lost it. |
| Fish Audio is not configured | Set `FISH_API_KEY` on the deployed Worker. |
| Fish returns 429 or 402 | Your free allowance or rate limit may have been reached. Wait, check Fish's account page, or configure the optional backup. |
| Recording nearly silent | Try a closer microphone or a clearer recording and listen to the preview. |
| Audio cannot be read | Export it as WAV or MP3 and try again. |
| Generation stops after some sections | Download the available partial WAV. Keep the activity log and check the provider's account status before retrying. |
| Pages is blank or old | Check the latest **Actions** run and refresh after it succeeds. |

## Local preview

From the project root, run `python -m http.server 8080 --directory web` and open `http://localhost:8080`. For a local preview to generate audio, configure the Worker origin as `http://localhost:8080` and redeploy it. Restore your GitHub origin afterward. Press Ctrl+C to stop the local server.

## Tests and source references

Run `npm test` from the project root with Node.js installed. Tests use simulated provider responses and do not contact or bill voice services.

Provider integration references

- [Fish Audio voice cloning](https://docs.fish.audio/features/voice-cloning)
- [Fish Audio text-to-speech API](https://docs.fish.audio/features/text-to-speech)
- [Murf instant voice cloning](https://murf.ai/api/docs/voices-styles/instant-voice-cloning)
- [Cloudflare Workers documentation](https://developers.cloudflare.com/workers/)
- [GitHub Pages deployment](https://docs.github.com/en/pages)

Only upload recordings you own or have permission to use. Voice likeness is approximate and depends on the quality of the recording and the provider. Review the providers' privacy and usage terms before sending personal audio.
