# Voice Studio: add 60dB

This update routes Fish Audio → 60dB → Murf when the respective backups are enabled.
It uses the 60dB speech endpoint with an existing 60dB voice ID. Create the clone in the 60dB website first.

1. Open https://60db.ai/voice-cloning and follow the link to sign in. Create an instant clone of your own voice and obtain its voice ID from the account.
2. Get an API key from https://app.60db.ai/ .
3. Open https://vercel.com/samuelprince123s-projects/voicestudioweb-vercel-service/settings/environment-variables
4. Add SIXTYDB_API_KEY with your key. Add SIXTYDB_FREE_ONLY with value true after confirming your account is on the free plan and paid top-ups are off. This flag enables the integration; provider billing controls remain in your 60dB account.
5. Deploy the updated project on Vercel and GitHub Pages. Open https://samuelprince123.github.io/VoiceStudioWeb/index.html .
6. Expand 60dB backup voice, enter your cloned voice ID and check the permission box. Test connection. The ID and choice are remembered in this browser.
7. Generate a short test. The dashboard at https://samuelprince123.github.io/VoiceStudioWeb/dashboard.html shows the observed routing.

The official pricing page advertises 3,000 monthly credits and commercial use. Check your account terms before publishing.
The integration has been tested with simulated provider responses. A real 60dB account test is still needed.
