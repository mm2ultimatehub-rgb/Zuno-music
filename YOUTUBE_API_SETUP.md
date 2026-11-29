# YouTube catalogue setup for ZUNO

ZUNO uses the official YouTube Data API v3 to display public music-video metadata, channel artwork and public playlists. Playback is through the visible official YouTube embedded player.

## Required GitHub Actions secret

1. Open Google Cloud Console: https://console.cloud.google.com/
2. Create or select a Google Cloud project.
3. Enable **YouTube Data API v3** under APIs & Services → Library.
4. Create an API key under APIs & Services → Credentials.
5. Restrict the key to **YouTube Data API v3**. Do not use an unrestricted key.
6. In this GitHub repository open Settings → Secrets and variables → Actions → New repository secret.
7. Add:
   - Name: `VITE_YOUTUBE_API_KEY`
   - Value: the restricted API key.

The Android and desktop release workflows inject this key during the Vite build. For local development, use an untracked `.env.local` file:

```dotenv
VITE_YOUTUBE_API_KEY=your_restricted_key
```

The key is bundled into the client app, so it is not a private credential. Restrict it to YouTube Data API v3 and monitor its quota. Never place a service-role key, OAuth client secret, or other server credential in a `VITE_*` variable.

## What the key enables

- Search public music videos and channels.
- Display thumbnail, title, channel and duration metadata.
- Discover public playlists and open them in the official embedded player.
- Load a home feed with popular music videos, new music and playlist artwork.

A user Google sign-in is not required to search public videos and playlists. Google OAuth does not grant permission to extract or download YouTube audio.

## Playback and offline boundaries

YouTube music videos and playlists play in the visible YouTube embedded player, with YouTube controls, ads and attribution. The Data API key does not authorize extracting audio, creating an MP3, background audio-only playback, or saving YouTube streams for offline use. ZUNO's native background playback and offline library remain available for audio files that the user owns or is otherwise licensed to download.

Official references:
- https://developers.google.com/youtube/v3/getting-started
- https://developers.google.com/youtube/iframe_api_reference
- https://developers.google.com/youtube/terms/developer-policies
