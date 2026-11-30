# Third-party notices

## noFAYZ/zuno

The YouTube Music public-catalogue integration in ZUNO Music is adapted from the architecture and publicly available integration approach of [noFAYZ/zuno](https://github.com/noFAYZ/zuno).

- Upstream project: noFAYZ/zuno
- License: Apache License 2.0
- License text: [licenses/noFAYZ-zuno-APACHE-2.0.txt](licenses/noFAYZ-zuno-APACHE-2.0.txt)
- Adapted areas: src/utils/youtubeMusicApi.ts, src-tauri/src/lib.rs, and related search/player wiring.

The app displays YouTube Music catalogue entries and plays selected videos through YouTube's official visible player. It does not extract separate YouTube audio streams or create YouTube offline copies.

The upstream project and this integration are not affiliated with or endorsed by Google or YouTube.

## AndroidX Media3

ZUNO Music uses AndroidX Media3 libraries for native Android playback, media sessions, download management and caching. These libraries are distributed under their respective AndroidX open-source licenses. The dependencies are declared in the generated Android app Gradle configuration by scripts/prepare-android.mjs.
