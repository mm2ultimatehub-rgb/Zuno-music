# YouTube catalog setup

ZUNO now uses the official YouTube Data API v3 for public music-video metadata and playlist discovery, and the official YouTube embedded player for playback.

## Create the API key

1. Open the [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a Google Cloud project.
3. Open **APIs & Services → Library** and enable **YouTube Data API v3**.
4. Open **APIs & Services → Credentials → Create credentials → API key**.
5. Restrict the key to **YouTube Data API v3**. Do not use an unrestricted key.

The public catalogue only needs an API key; signing in with a Google account is not required to search public videos and playlists.

## Add the key to ZUNO builds

In the GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret**.

- Name: `VITE_YOUTUBE_API_KEY`
- Value: paste the restricted API key

The Android and desktop build workflows pass this value to Vite. For local development, put the same variable in an untracked `.env.local` file:

```dotenv
VITE_YOUTUBE_API_KEY=your_restricted_key
```

Because Vite embeds `VITE_*` values into the app bundle, this key is visible in the client. Restrict it to YouTube Data API v3 and monitor its quota; never put a service-account key or unrelated secret here.

## Playback and offline limits

ZUNO displays public video and playlist metadata returned by the Data API. Playback uses the visible YouTube embedded player, with YouTube controls and attribution.

A YouTube API key or ordinary Google OAuth consent does **not** grant permission to extract audio, download YouTube audiovisual content into ZUNO, play it in a hidden/background player, or offer offline copies. Those features require YouTube's prior written approval and any necessary rights-holder permissions. ZUNO's own background and offline player remains available for audio files the user owns or is otherwise licensed to download.

Official references:
- [YouTube Data API overview](https://developers.google.com/youtube/data/getting-started)
- [YouTube IFrame player parameters](https://developers.google.com/youtube/player_parameters)
- [YouTube API developer policies](https://developers.google.com/youtube/terms/developer-policies)
