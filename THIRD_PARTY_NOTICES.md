# Third-party notices

## noFAYZ/zuno

The YouTube Music public-catalogue integration in ZUNO Music is adapted from the architecture and publicly available integration approach of [noFAYZ/zuno](https://github.com/noFAYZ/zuno).

- Upstream project: noFAYZ/zuno
- License: Apache License 2.0
- License text: [licenses/noFAYZ-zuno-APACHE-2.0.txt](licenses/noFAYZ-zuno-APACHE-2.0.txt)
- Adapted areas: src/utils/youtubeMusicApi.ts, src-tauri/src/lib.rs, and related search/player wiring.

The catalogue integration uses public YouTube Music metadata through youtubei.js and resolves short-lived online audio streams for in-app playback. On Android, the app hands the resolved stream to its own AndroidX Media3 foreground playback service and Media3 download/cache system. The noFAYZ-derived catalogue integration does not copy stored Google cookies or private account databases.

The upstream project and this integration are not affiliated with or endorsed by Google or YouTube.

## AndroidX Media3

ZUNO Music uses AndroidX Media3 libraries for native Android playback, media sessions, download management and caching. These libraries are distributed under their respective AndroidX open-source licenses. The dependencies are declared in the generated Android app Gradle configuration by scripts/prepare-android.mjs.

## ZUNO-Obfuscator

ZUNO Music's Android build fetches the separately maintained, version-pinned resolver from [mm2ultimatehub-rgb/ZUNO-Obfuscator](https://github.com/mm2ultimatehub-rgb/ZUNO-Obfuscator) at commit `f5fd8ee448b139cfa7bfe64f045ba2ac17369a08`. The build copies its Kotlin sources and bundled QuickJS assets into a local Android library module and includes the upstream `LICENSE` file with that module. The resolver is distributed under GPL-3.0; its source-file copyright and attribution notices are preserved.
