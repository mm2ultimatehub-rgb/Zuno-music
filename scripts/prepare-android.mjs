import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const appGradlePath = path.resolve('android/app/build.gradle');
const manifestPath = path.resolve('android/app/src/main/AndroidManifest.xml');

if (!fs.existsSync(appGradlePath) || !fs.existsSync(manifestPath)) {
  throw new Error('Capacitor Android project was not generated before prepare-android.');
}

// Pin the Android-native YouTube resolver module used by the main ZUNO app.
const resolverProjectPath = path.resolve('android/zuno-obfuscator');
const resolverCommit = 'f5fd8ee448b139cfa7bfe64f045ba2ac17369a08';
if (!fs.existsSync(path.join(resolverProjectPath, 'src/main/assets/youtubei/youtubei.bundle.js'))) {
  fs.rmSync(resolverProjectPath, { recursive: true, force: true });
  fs.mkdirSync(resolverProjectPath, { recursive: true });
  execFileSync('git', ['init', resolverProjectPath], { stdio: 'inherit' });
  execFileSync('git', ['-C', resolverProjectPath, 'remote', 'add', 'origin', 'https://github.com/mm2ultimatehub-rgb/ZUNO-Obfuscator.git'], { stdio: 'inherit' });
  execFileSync('git', ['-C', resolverProjectPath, 'fetch', '--depth=1', 'origin', resolverCommit], { stdio: 'inherit' });
  execFileSync('git', ['-C', resolverProjectPath, 'checkout', '--detach', 'FETCH_HEAD'], { stdio: 'inherit' });
}

const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const versionName = process.env.ZUNO_VERSION_NAME || packageJson.version;
const rawVersionCode = Number.parseInt(process.env.ZUNO_VERSION_CODE || '1', 10);
const versionCode = Number.isInteger(rawVersionCode) && rawVersionCode > 0
  ? Math.min(rawVersionCode, 2_100_000_000)
  : 1;

function locateBlock(source, pattern, startAt = 0) {
  const match = pattern.exec(source.slice(startAt));
  if (!match) return null;
  const matchStart = startAt + match.index;
  const open = source.indexOf('{', matchStart);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return { start: matchStart, open, close: i };
    }
  }
  return null;
}

// AGP 9.5.1 has built-in Kotlin support. Pin its built-in compiler to 2.4.21
// so it can read the Kotlin 2.4 metadata used by the QuickJS dependency.
// Do not apply org.jetbrains.kotlin.android in either Android module.
const rootGradlePath = path.resolve('android/build.gradle');
let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
// Match the API 37 / Android Gradle Plugin toolchain used by the main ZUNO
// app and required by the pinned QuickJS Android artifact.
rootGradle = rootGradle.replace(
  /com\.android\.tools\.build:gradle:[0-9.]+/,
  'com.android.tools.build:gradle:9.5.1',
);
if (!rootGradle.includes('kotlin-gradle-plugin:2.4.21')) {
  const buildscriptBlock = locateBlock(rootGradle, /\bbuildscript\s*\{/);
  if (!buildscriptBlock) {
    // Some Capacitor templates use the plugins DSL and have no root buildscript block.
    // Add an isolated buildscript block with the repositories needed by the Kotlin plugin.
    rootGradle = `buildscript {
    repositories { google(); mavenCentral() }
    dependencies { classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21' }
}
` + rootGradle;
  } else {
    const buildscriptText = rootGradle.slice(buildscriptBlock.open + 1, buildscriptBlock.close);
    if (!/\brepositories\s*\{/.test(buildscriptText)) {
      rootGradle = rootGradle.slice(0, buildscriptBlock.close)
        + "\n    repositories { google(); mavenCentral() }\n"
        + rootGradle.slice(buildscriptBlock.close);
    }

    const refreshedBuildscript = locateBlock(rootGradle, /\bbuildscript\s*\{/);
    const rootDependencies = locateBlock(rootGradle, /\bdependencies\s*\{/, refreshedBuildscript.open + 1);
    if (rootDependencies && rootDependencies.start < refreshedBuildscript.close) {
      rootGradle = rootGradle.slice(0, rootDependencies.close)
        + "\n        classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21'\n"
        + rootGradle.slice(rootDependencies.close);
    } else {
      rootGradle = rootGradle.slice(0, refreshedBuildscript.close)
        + "\n    dependencies { classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21' }\n"
        + rootGradle.slice(refreshedBuildscript.close);
    }
  }
}
fs.writeFileSync(rootGradlePath, rootGradle);

const wrapperPropertiesPath = path.resolve('android/gradle/wrapper/gradle-wrapper.properties');
let wrapperProperties = fs.readFileSync(wrapperPropertiesPath, 'utf8');
wrapperProperties = wrapperProperties.replace(
  /distributionUrl=.*gradle-[0-9.]+-(?:all|bin)\.zip/,
  'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.9.1-bin.zip',
);
fs.writeFileSync(wrapperPropertiesPath, wrapperProperties);

const variablesPath = path.resolve('android/variables.gradle');
let variables = fs.readFileSync(variablesPath, 'utf8');
variables = variables.replace(/compileSdkVersion\s*=\s*\d+/, 'compileSdkVersion = 37');
variables = variables.replace(/minSdkVersion\s*=\s*\d+/, 'minSdkVersion = 26');
fs.writeFileSync(variablesPath, variables);

const resolverBuildFile = path.join(resolverProjectPath, 'build.gradle.kts');
fs.rmSync(resolverBuildFile, { force: true });
fs.writeFileSync(path.join(resolverProjectPath, 'build.gradle'), `
apply plugin: 'com.android.library'

android {
    namespace 'moe.rukamori.archivetune.morideobfuscator'
    compileSdk rootProject.ext.compileSdkVersion
    defaultConfig { minSdkVersion rootProject.ext.minSdkVersion }
    compileOptions {
        sourceCompatibility JavaVersion.VERSION_21
        targetCompatibility JavaVersion.VERSION_21
    }
}

dependencies {
    implementation 'org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0'
    api 'com.squareup.okhttp3:okhttp:5.5.1'
    implementation 'io.github.dokar3:quickjs-kt:1.0.18'
}
`);

const settingsPath = path.resolve('android/settings.gradle');
let settings = fs.readFileSync(settingsPath, 'utf8');
if (!settings.includes("include ':zuno-obfuscator'")) {
  settings += "\ninclude ':zuno-obfuscator'\nproject(':zuno-obfuscator').projectDir = new File('./zuno-obfuscator')\n";
  fs.writeFileSync(settingsPath, settings);
}

let gradle = fs.readFileSync(appGradlePath, 'utf8');
if (!gradle.includes("implementation project(':zuno-obfuscator')")) {
  const moduleDependencies = locateBlock(gradle, /dependencies\s*\{/);
  if (!moduleDependencies) throw new Error('Could not locate app dependencies for native YouTube resolver.');
  gradle = gradle.slice(0, moduleDependencies.close)
    + "\n    implementation project(':zuno-obfuscator')\n"
    + gradle.slice(moduleDependencies.close);
}
if (!gradle.includes("sourceCompatibility JavaVersion.VERSION_21")) {
  const androidConfig = locateBlock(gradle, /android\s*\{/);
  if (!androidConfig) throw new Error('Could not locate Android app configuration for Kotlin.');
  gradle = gradle.slice(0, androidConfig.close)
    + "\n    compileOptions { sourceCompatibility JavaVersion.VERSION_21; targetCompatibility JavaVersion.VERSION_21 }\n"
    + gradle.slice(androidConfig.close);
}
const defaultConfig = locateBlock(gradle, /\bdefaultConfig\s*\{/);
if (!defaultConfig) throw new Error('Could not locate Android defaultConfig block.');
const defaultBody = gradle.slice(defaultConfig.open + 1, defaultConfig.close)
  .replace(/\bversionCode\s*[= ]\s*\d+/, `versionCode ${versionCode}`)
  .replace(/\bversionName\s*[= ]\s*["'][^"']+["']/, `versionName "${versionName}"`);
gradle = gradle.slice(0, defaultConfig.open + 1) + defaultBody + gradle.slice(defaultConfig.close);

const keystorePath = process.env.ZUNO_KEYSTORE_PATH;
if (keystorePath) {
  const androidBlock = locateBlock(gradle, /\bandroid\s*\{/);
  if (!androidBlock) throw new Error('Could not locate Android Gradle configuration.');
  const signingConfig = `
    signingConfigs {
        zunoRelease {
            storeFile file(System.getenv("ZUNO_KEYSTORE_PATH"))
            storePassword System.getenv("ZUNO_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ZUNO_KEY_ALIAS")
            keyPassword System.getenv("ZUNO_KEY_PASSWORD")
        }
    }
`;
  gradle = gradle.slice(0, androidBlock.open + 1) + signingConfig + gradle.slice(androidBlock.open + 1);

  const buildTypes = locateBlock(gradle, /\bbuildTypes\s*\{/);
  const releaseBlock = buildTypes
    ? locateBlock(gradle, /\brelease\s*\{/, buildTypes.open + 1)
    : null;
  if (!releaseBlock) throw new Error('Could not locate Android release build type.');
  gradle = gradle.slice(0, releaseBlock.open + 1)
    + '\n            signingConfig signingConfigs.zunoRelease\n'
    + gradle.slice(releaseBlock.open + 1);
}

const dependenciesBlock = locateBlock(gradle, /\bdependencies\s*\{/);
if (!dependenciesBlock) throw new Error('Could not locate Android dependencies block.');
if (!gradle.includes('androidx.media3:media3-exoplayer')) {
  const media3Dependencies = `
    implementation "androidx.media3:media3-exoplayer:1.11.1"
    implementation "androidx.media3:media3-session:1.11.1"
    implementation "androidx.media3:media3-database:1.11.1"
`;
  gradle = gradle.slice(0, dependenciesBlock.close) + media3Dependencies + gradle.slice(dependenciesBlock.close);
}


// The resolver exposes okhttp3.Dns in its public API and the app imports it
// directly. Publish the resolver dependency and ensure the app's compile classpath
// declares OkHttp explicitly (do not rely on a substring check that can match comments).
const okhttpDependency = /^\s*(?:api|implementation)\s+['"]com\.squareup\.okhttp3:okhttp:[^'"]+['"]/m;
const appDependenciesMarker = /^\s*dependencies\s*\{\s*$/m;
if (!okhttpDependency.test(gradle)) {
  if (!appDependenciesMarker.test(gradle)) {
    throw new Error('Could not locate the Android app dependencies block for OkHttp.');
  }
  gradle = gradle.replace(
    appDependenciesMarker,
    (match) => match + "\n    implementation 'com.squareup.okhttp3:okhttp:5.5.1'",
  );
}
if (!okhttpDependency.test(gradle)) {
  throw new Error('OkHttp dependency was not added to the Android app compile classpath.');
}

// AGP 9 rejects the legacy ProGuard default file because it disables R8 optimizations.
gradle = gradle.replace(
  /getDefaultProguardFile\(\s*['"]proguard-android\.txt['"]\s*\)/g,
  "getDefaultProguardFile('proguard-android-optimize.txt')",
);

const playbackAuthDependencies = [
  'androidx.annotation:annotation:1.11.0',
  'org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0',
  'com.jakewharton.timber:timber:5.0.1',
];
for (const dependency of playbackAuthDependencies) {
  const singleQuoted = "implementation '" + dependency + "'";
  const doubleQuoted = 'implementation "' + dependency + '"';
  if (!gradle.includes(singleQuoted) && !gradle.includes(doubleQuoted)) {
    gradle = gradle.replace(
      appDependenciesMarker,
      (match) => match + "\n    implementation '" + dependency + "'",
    );
  }
}

fs.writeFileSync(appGradlePath, gradle);

let manifest = fs.readFileSync(manifestPath, 'utf8');
const activityStart = manifest.indexOf('<activity');
const activityOpenEnd = activityStart >= 0 ? manifest.indexOf('>', activityStart) : -1;
if (activityStart < 0 || activityOpenEnd < 0 || !manifest.includes('</activity>')) {
  throw new Error('Could not locate the Android MainActivity in AndroidManifest.xml.');
}
const activityTag = manifest.slice(activityStart, activityOpenEnd + 1);
if (!activityTag.includes('android:launchMode=')) {
  manifest = manifest.slice(0, activityOpenEnd)
    + ' android:launchMode="singleTask"'
    + manifest.slice(activityOpenEnd);
}

const addIntentFilter = (marker, xml) => {
  if (manifest.includes(marker)) return;
  const insertAt = manifest.indexOf('</activity>', activityStart);
  if (insertAt < 0) throw new Error('Could not locate the MainActivity closing tag.');
  manifest = manifest.slice(0, insertAt) + xml + manifest.slice(insertAt);
};

addIntentFilter('android:scheme="zuno" android:host="auth"', `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="zuno" android:host="auth" android:pathPrefix="/callback" />
            </intent-filter>
`);
addIntentFilter('android:scheme="zunomusic" android:host="import"', `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="zunomusic" android:host="import" />
            </intent-filter>
`);

// Install a native Media3 foreground service so Android playback survives
// screen-off/background transitions and exposes lock-screen media controls.
const capacitorConfig = fs.readFileSync(path.resolve('capacitor.config.ts'), 'utf8');
const appIdMatch = capacitorConfig.match(/appId:\s*['"]([^'"]+)['"]/);
if (!appIdMatch) throw new Error('Could not read appId from capacitor.config.ts.');
const appId = appIdMatch[1];
const packagePath = appId.split('.').join('/');
const appJavaRoot = path.resolve('android/app/src/main/java');
const nativePackagePath = path.join(appJavaRoot, packagePath, 'nativeplayback');
fs.mkdirSync(nativePackagePath, { recursive: true });

// Copy the ArchiveTune BotGuard implementation into the generated Android app.
// The upstream package names are kept intact so the original call graph remains recognizable.
const potokenSourceDirectory = path.resolve(
  'native/android/src/main/kotlin/moe/rukamori/archivetune/utils/potoken',
);
const potokenTargetDirectory = path.resolve(
  'android/app/src/main/java/moe/rukamori/archivetune/utils/potoken',
);
if (!fs.existsSync(potokenSourceDirectory)) {
  throw new Error('ArchiveTune BotGuard source directory is missing.');
}
fs.mkdirSync(potokenTargetDirectory, { recursive: true });
for (const filename of fs.readdirSync(potokenSourceDirectory)) {
  if (!filename.endsWith('.kt')) continue;
  fs.copyFileSync(
    path.join(potokenSourceDirectory, filename),
    path.join(potokenTargetDirectory, filename),
  );
}

const playbackAuthTemplatePath = path.resolve(
  'native/android/src/main/kotlin/__APP_ID__/nativeplayback/YoutubePlaybackAuth.kt',
);
if (!fs.existsSync(playbackAuthTemplatePath)) {
  throw new Error('ArchiveTune playback authentication bridge is missing.');
}
const playbackAuthSource = fs.readFileSync(playbackAuthTemplatePath, 'utf8')
  .replaceAll('__APP_ID__', appId);
fs.writeFileSync(
  path.join(nativePackagePath, 'YoutubePlaybackAuth.kt'),
  playbackAuthSource,
);

const botGuardAssetSource = path.resolve('native/android/src/main/assets/po_token.html');
if (!fs.existsSync(botGuardAssetSource)) {
  throw new Error('ArchiveTune po_token.html asset is missing.');
}
const androidAssetsPath = path.resolve('android/app/src/main/assets');
fs.mkdirSync(androidAssetsPath, { recursive: true });
fs.copyFileSync(botGuardAssetSource, path.join(androidAssetsPath, 'po_token.html'));


const permissions = [
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
  'android.permission.WAKE_LOCK',
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
];
for (const permission of permissions) {
  const declaration = `<uses-permission android:name="${permission}" />`;
  if (!manifest.includes(declaration)) {
    const applicationTag = manifest.indexOf('<application');
    if (applicationTag < 0) throw new Error('Could not locate the Android application manifest element.');
    manifest = manifest.slice(0, applicationTag) + `    ${declaration}\n    ` + manifest.slice(applicationTag);
  }
}
if (!manifest.includes('android:name=".nativeplayback.ZunoPlaybackService"')) {
  const applicationClose = manifest.lastIndexOf('</application>');
  if (applicationClose < 0) throw new Error('Could not locate the Android application closing tag.');
  const serviceDeclaration = `
        <service
            android:name=".nativeplayback.ZunoPlaybackService"
            android:exported="true"
            android:stopWithTask="false"
            android:foregroundServiceType="mediaPlayback">
            <intent-filter>
                <action android:name="androidx.media3.session.MediaSessionService" />
            </intent-filter>
        </service>
`;
  manifest = manifest.slice(0, applicationClose) + serviceDeclaration + manifest.slice(applicationClose);
}
if (!manifest.includes('android:name=".nativeplayback.ZunoDownloadService"')) {
  const applicationClose = manifest.lastIndexOf('</application>');
  if (applicationClose < 0) throw new Error('Could not locate the Android application closing tag for download service.');
  const serviceDeclaration = `
        <service
            android:name=".nativeplayback.ZunoDownloadService"
            android:exported="false"
            android:stopWithTask="false"
            android:foregroundServiceType="dataSync">
            <intent-filter>
                <action android:name="androidx.media3.exoplayer.downloadService.action.RESTART" />
            </intent-filter>
        </service>
`;
  manifest = manifest.slice(0, applicationClose) + serviceDeclaration + manifest.slice(applicationClose);
}

const serviceSource = `package ${appId}.nativeplayback;

import android.content.Intent;
import android.net.Uri;
import android.media.audiofx.BassBoost;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

public final class ZunoPlaybackService extends MediaSessionService {
    public static final String ACTION_PLAY = "${appId}.PLAY";
    public static final String ACTION_SET_QUEUE = "${appId}.SET_QUEUE";
    public static final String ACTION_SET_REPEAT = "${appId}.SET_REPEAT";
    public static final String ACTION_SET_SHUFFLE = "${appId}.SET_SHUFFLE";
    public static final String ACTION_PAUSE = "${appId}.PAUSE";
    public static final String ACTION_RESUME = "${appId}.RESUME";
    public static final String ACTION_STOP = "${appId}.STOP";
    private static final String FALLBACK_USER_AGENT =
        "com.google.android.youtube/21.03.36(Linux; U; Android 16; en_US; SM-S908E Build/TP1A.220624.014) gzip";

    private static volatile ZunoPlaybackService instance;
    private ExoPlayer player;
    private MediaSession mediaSession;
    private BassBoost bassBoost;
    private float bassBoostLevel;
    private String playerUserAgent;
    private String playerHeadersKey;

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
    }

    private void ensurePlayer(String userAgent, String requestHeadersJson) {
        String selectedUserAgent = userAgent == null || userAgent.trim().isEmpty()
            ? FALLBACK_USER_AGENT
            : userAgent.trim();
        Map<String, String> requestHeaders = parseRequestHeaders(requestHeadersJson);
        String selectedHeadersKey = new JSONObject(requestHeaders).toString();
        if (player != null && selectedUserAgent.equals(playerUserAgent)
            && selectedHeadersKey.equals(playerHeadersKey)) return;

        releaseBassBoost();
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        if (player != null) {
            player.release();
            player = null;
        }

        DataSource.Factory dataSourceFactory =
            ZunoDownloadEngine.createPlaybackDataSource(this, selectedUserAgent, requestHeaders);
        player = new ExoPlayer.Builder(this)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(dataSourceFactory))
            .build();
        player.setAudioAttributes(
            new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(),
            true
        );
        player.setWakeMode(C.WAKE_MODE_LOCAL);
        applyBassBoost();
        mediaSession = new MediaSession.Builder(this, player).build();

        // Refresh the media notification on the actual playing transition.
        // MediaSessionService promotes itself to a media foreground service
        // from this notification, which is what keeps audio alive after the
        // Activity / WebView is destroyed.
        player.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                triggerNotificationUpdate();
            }
        });
        playerUserAgent = selectedUserAgent;
        playerHeadersKey = selectedHeadersKey;
    }

    public void setBassBoost(float level) {
        bassBoostLevel = Math.max(0.0f, Math.min(1.0f, level));
        applyBassBoost();
    }

    private void applyBassBoost() {
        if (player == null) return;
        try {
            if (bassBoost == null) {
                bassBoost = new BassBoost(0, player.getAudioSessionId());
            }
            bassBoost.setStrength((short) Math.round(bassBoostLevel * 1000.0f));
            bassBoost.setEnabled(bassBoostLevel > 0.001f);
        } catch (Exception ignored) {
            releaseBassBoost();
        }
    }

    private void releaseBassBoost() {
        if (bassBoost == null) return;
        try {
            bassBoost.setEnabled(false);
        } catch (Exception ignored) {
            // Audio effects are optional and may be unavailable on some devices.
        }
        try {
            bassBoost.release();
        } catch (Exception ignored) {
            // Ignore vendor audio-effect release failures.
        }
        bassBoost = null;
    }

    private static Map<String, String> parseRequestHeaders(String rawHeaders) {
        Map<String, String> result = new HashMap<>();
        try {
            JSONObject json = new JSONObject(rawHeaders == null ? "{}" : rawHeaders);
            Iterator<String> names = json.keys();
            while (names.hasNext()) {
                String name = names.next();
                String value = json.optString(name, "");
                String normalized = name.toLowerCase(java.util.Locale.ROOT);
                if (name.isEmpty() || value.isEmpty()
                    || name.indexOf('\\r') >= 0 || name.indexOf('\\n') >= 0
                    || value.indexOf('\\r') >= 0 || value.indexOf('\\n') >= 0
                    || normalized.equals("user-agent") || normalized.equals("host")
                    || normalized.equals("connection") || normalized.equals("content-length")) continue;
                result.put(name, value);
            }
        } catch (Exception ignored) {
            // Invalid optional headers must not prevent playback.
        }
        return result;
    }

    private MediaItem createQueueItem(JSONObject data) {
        String url = data.optString("url", "");
        if (!url.startsWith("https://")) return null;

        MediaMetadata metadata = new MediaMetadata.Builder()
            .setTitle(data.optString("title", "ZUNO Music"))
            .setArtist(data.optString("artist", ""))
            .setAlbumTitle(data.optString("album", ""))
            .setArtworkUri(parseUri(data.optString("artworkUrl", "")))
            .build();
        String mediaId = data.optString("id", url);
        return new MediaItem.Builder()
            .setMediaId(mediaId)
            .setUri(Uri.parse(url))
            .setCustomCacheKey(mediaId)
            .setMediaMetadata(metadata)
            .build();
    }

    private void setQueueFromIntent(Intent intent) {
        if (player == null) return;
        try {
            JSONArray queue = new JSONArray(intent.getStringExtra("queueJson"));
            List<MediaItem> items = new ArrayList<>();
            String currentId = player.getCurrentMediaItem() == null
                ? ""
                : player.getCurrentMediaItem().mediaId;
            int startIndex = Math.max(0, intent.getIntExtra("startIndex", 0));
            boolean currentFound = false;

            for (int index = 0; index < queue.length(); index++) {
                MediaItem item = createQueueItem(queue.getJSONObject(index));
                if (item == null) continue;
                items.add(item);
                if (!currentId.isEmpty() && currentId.equals(item.mediaId)) {
                    startIndex = items.size() - 1;
                    currentFound = true;
                }
            }

            if (items.isEmpty()) return;
            if (!currentFound) startIndex = Math.min(startIndex, items.size() - 1);
            long positionMs = currentFound && player.getPlaybackState() != Player.STATE_ENDED
                ? player.getCurrentPosition()
                : 0L;
            player.setMediaItems(items, startIndex, positionMs);
            player.prepare();
            player.play();
        } catch (Exception ignored) {
            // Keep the already-playing single item if a queue update is malformed.
        }
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        if (intent != null) {
            String action = intent.getAction();
            if (ACTION_PLAY.equals(action)) {
                String url = intent.getStringExtra("url");
                if (url != null && url.startsWith("https://")) {
                    ensurePlayer(intent.getStringExtra("userAgent"), intent.getStringExtra("requestHeaders"));
                    MediaMetadata metadata = new MediaMetadata.Builder()
                        .setTitle(intent.getStringExtra("title"))
                        .setArtist(intent.getStringExtra("artist"))
                        .setAlbumTitle(intent.getStringExtra("album"))
                        .setArtworkUri(parseUri(intent.getStringExtra("artworkUrl")))
                        .build();
                    String mediaId = intent.getStringExtra("id");
                    if (mediaId == null || mediaId.isEmpty()) mediaId = url;
                    MediaItem item = new MediaItem.Builder()
                        .setMediaId(mediaId)
                        .setUri(Uri.parse(url))
                        .setCustomCacheKey(mediaId)
                        .setMediaMetadata(metadata)
                        .build();
                    player.setMediaItem(item);
                    player.prepare();
                    player.play();
                }
            } else if (ACTION_SET_QUEUE.equals(action)) {
                setQueueFromIntent(intent);
            } else if (ACTION_SET_REPEAT.equals(action)) {
                if (player != null) {
                    String mode = intent.getStringExtra("repeatMode");
                    player.setRepeatMode("one".equals(mode)
                        ? Player.REPEAT_MODE_ONE
                        : ("off".equals(mode) ? Player.REPEAT_MODE_OFF : Player.REPEAT_MODE_ALL));
                }
            } else if (ACTION_SET_SHUFFLE.equals(action)) {
                if (player != null) player.setShuffleModeEnabled(intent.getBooleanExtra("enabled", false));
            } else if (ACTION_PAUSE.equals(action)) {
                if (player != null) player.pause();
            } else if (ACTION_RESUME.equals(action)) {
                if (player != null) player.play();
            } else if (ACTION_STOP.equals(action)) {
                if (player != null) {
                    player.stop();
                    player.clearMediaItems();
                }
            }
        }
        return super.onStartCommand(intent, flags, startId);
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        // Keep audio alive when Android removes the app task from Recents.
        // isPlaying() can be false during a short rebuffer; playWhenReady stays
        // true while Media3 is still expected to continue playback.
        boolean shouldKeepPlayback =
            isPlaybackOngoing() &&
            player != null &&
            player.getMediaItemCount() > 0 &&
            player.getPlayWhenReady() &&
            player.getPlaybackState() != Player.STATE_IDLE &&
            player.getPlaybackState() != Player.STATE_ENDED;

        if (shouldKeepPlayback) {
            // MediaSessionService has already promoted itself to a media
            // foreground service while playback is ongoing. Do not call the
            // default task-removal handler, which can pause/stop idle sessions.
            return;
        }

        super.onTaskRemoved(rootIntent);
    }

    private static Uri parseUri(String value) {
        return value == null || value.isEmpty() ? null : Uri.parse(value);
    }

    public static ZunoPlaybackService getInstance() {
        return instance;
    }

    @Nullable
    public ExoPlayer getPlayer() {
        return player;
    }

    @Nullable
    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override
    public void onDestroy() {
        instance = null;
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        releaseBassBoost();
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }
}
`;

const pluginSource = `package ${appId}.nativeplayback;

import android.content.Intent;
import android.net.Uri;
import androidx.core.content.ContextCompat;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.offline.Download;
import androidx.media3.exoplayer.offline.DownloadCursor;
import androidx.media3.exoplayer.offline.DownloadIndex;
import androidx.media3.exoplayer.offline.DownloadManager;
import androidx.media3.exoplayer.offline.DownloadRequest;
import androidx.media3.exoplayer.offline.DownloadService;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "ZunoPlayback")
public final class ZunoPlaybackPlugin extends Plugin {
    private static final int DOWNLOAD_STOP_REASON_USER = 1;
    private static final ExecutorService DOWNLOAD_QUERY_EXECUTOR =
        Executors.newSingleThreadExecutor();

    private final DownloadManager.Listener downloadListener = new DownloadManager.Listener() {
        @Override
        public void onDownloadChanged(DownloadManager manager, Download download, Exception finalException) {
            JSObject snapshot = downloadSnapshot(download, finalException);
            if (snapshot != null) notifyListeners("downloadChanged", snapshot);
        }

        @Override
        public void onDownloadRemoved(DownloadManager manager, Download download) {
            JSObject removed = new JSObject();
            removed.put("id", download.request.id);
            notifyListeners("downloadRemoved", removed);
        }
    };

    @Override
    public void load() {
        super.load();
        ZunoDownloadEngine.getDownloadManager(getContext()).addListener(downloadListener);
    }

    @PluginMethod
    public void downloadTrack(PluginCall call) {
        JSONObject track = call.getData().optJSONObject("track");
        if (track == null) {
            call.reject("Track metadata is required.");
            return;
        }
        String id = track.optString("id", "").trim();
        String videoId = track.optString("providerTrackId", "").trim();
        if (!id.matches("[A-Za-z0-9._:-]{1,180}") ||
            !videoId.matches("[A-Za-z0-9_-]{11}") ||
            !"youtube-music".equals(track.optString("provider"))) {
            call.reject("A valid YouTube Music track is required.");
            return;
        }
        try {
            DownloadRequest request = new DownloadRequest.Builder(
                id,
                Uri.parse("https://www.youtube.com/watch?v=" + videoId)
            )
                .setMimeType("audio/mp4")
                .setCustomCacheKey(id)
                .setData(track.toString().getBytes(StandardCharsets.UTF_8))
                .build();
            DownloadService.sendAddDownload(
                getContext(), ZunoDownloadService.class, request, Download.STOP_REASON_NONE, true
            );
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not queue offline download: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void getDownloads(PluginCall call) {
        final DownloadIndex index =
            ZunoDownloadEngine.getDownloadManager(getContext()).getDownloadIndex();
        DOWNLOAD_QUERY_EXECUTOR.execute(() -> {
            DownloadCursor cursor = null;
            try {
                JSArray items = new JSArray();
                cursor = index.getDownloads(new int[0]);
                while (cursor.moveToNext()) {
                    JSObject snapshot = downloadSnapshot(cursor.getDownload(), null);
                    if (snapshot != null) items.put(snapshot);
                }
                JSObject result = new JSObject();
                result.put("downloads", items);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Could not read offline downloads: " + error.getMessage(), error);
            } finally {
                if (cursor != null) cursor.close();
            }
        });
    }

    @PluginMethod
    public void pauseDownload(PluginCall call) {
        String id = call.getString("id", "").trim();
        if (id.isEmpty()) {
            call.reject("A download ID is required.");
            return;
        }
        try {
            DownloadService.sendSetStopReason(
                getContext(), ZunoDownloadService.class, id, DOWNLOAD_STOP_REASON_USER, true
            );
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not pause download: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void resumeDownload(PluginCall call) {
        String id = call.getString("id", "").trim();
        if (id.isEmpty()) {
            call.reject("A download ID is required.");
            return;
        }
        final DownloadIndex index =
            ZunoDownloadEngine.getDownloadManager(getContext()).getDownloadIndex();
        DOWNLOAD_QUERY_EXECUTOR.execute(() -> {
            try {
                Download existing = index.getDownload(id);
                if (existing == null) {
                    call.reject("The download record no longer exists.");
                    return;
                }
                if (existing.state == Download.STATE_FAILED) {
                    DownloadService.sendAddDownload(
                        getContext(), ZunoDownloadService.class, existing.request, true
                    );
                } else {
                    DownloadService.sendSetStopReason(
                        getContext(), ZunoDownloadService.class, id, Download.STOP_REASON_NONE, true
                    );
                }
                call.resolve();
            } catch (Exception error) {
                call.reject("Could not resume download: " + error.getMessage(), error);
            }
        });
    }

    @PluginMethod
    public void removeDownload(PluginCall call) {
        String id = call.getString("id", "").trim();
        if (id.isEmpty()) {
            call.reject("A download ID is required.");
            return;
        }
        try {
            DownloadService.sendRemoveDownload(
                getContext(), ZunoDownloadService.class, id, true
            );
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not remove download: " + error.getMessage(), error);
        }
    }

    private JSObject downloadSnapshot(Download download, Exception finalException) {
        try {
            JSONObject track = new JSONObject(
                new String(download.request.data, StandardCharsets.UTF_8)
            );
            JSObject result = new JSObject();
            result.put("id", download.request.id);
            String status;
            switch (download.state) {
                case Download.STATE_COMPLETED: status = "completed"; break;
                case Download.STATE_DOWNLOADING: status = "downloading"; break;
                case Download.STATE_FAILED: status = "error"; break;
                case Download.STATE_STOPPED: status = "paused"; break;
                default: status = "queued"; break;
            }
            float rawProgress = download.getPercentDownloaded();
            int progress = status.equals("completed") ? 100 :
                (rawProgress < 0 ? 0 : Math.max(0, Math.min(99, Math.round(rawProgress))));
            result.put("status", status);
            result.put("progress", progress);
            result.put("downloadedBytes", download.getBytesDownloaded());
            result.put("totalBytes", Math.max(0L, download.contentLength));
            result.put("track", new JSObject(track.toString()));
            if (finalException != null) {
                result.put("errorMessage", finalException.getMessage() == null
                    ? finalException.getClass().getSimpleName() : finalException.getMessage());
            } else if (status.equals("error")) {
                result.put("errorMessage", "Offline download failed (" + download.failureReason + ")");
            }
            return result;
        } catch (Exception ignored) {
            return null;
        }
    }

    @PluginMethod
    public void resolveAudio(PluginCall call) {
        String videoId = call.getString("videoId");
        if (videoId == null || !videoId.matches("[A-Za-z0-9_-]{11}")) {
            call.reject("A valid YouTube video ID is required.");
            return;
        }
        YoutubeAudioResolver.resolve(getContext(), videoId).whenComplete((result, error) -> {
            if (error != null) {
                Throwable cause = error.getCause() == null ? error : error.getCause();
                Exception exception = cause instanceof Exception
                    ? (Exception) cause : new Exception(cause);
                call.reject("Native YouTube audio resolution failed: " + cause.getMessage(), exception);
                return;
            }
            try {
                call.resolve(new JSObject(result.toString()));
            } catch (org.json.JSONException jsonError) {
                call.reject("Could not convert the resolved audio stream to JSON.", jsonError);
            }
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("A valid HTTPS audio stream URL is required.");
            return;
        }
        Intent intent = new Intent(getContext(), ZunoPlaybackService.class)
            .setAction(ZunoPlaybackService.ACTION_PLAY)
            .putExtra("id", call.getString("id", ""))
            .putExtra("url", url)
            .putExtra("title", call.getString("title", "ZUNO Music"))
            .putExtra("artist", call.getString("artist", ""))
            .putExtra("album", call.getString("album", ""))
            .putExtra("artworkUrl", call.getString("artworkUrl", ""))
            .putExtra("userAgent", call.getString("userAgent", ""))
            .putExtra("requestHeaders", call.getData().optJSONObject("requestHeaders") == null
                ? "{}" : call.getData().optJSONObject("requestHeaders").toString());
        try {
            ContextCompat.startForegroundService(getContext(), intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not start native playback service: " + error.getMessage());
        }
    }

    @PluginMethod
    public void setQueue(PluginCall call) {
        JSONArray tracks = call.getData().optJSONArray("tracks");
        if (tracks == null || tracks.length() == 0) {
            call.reject("A non-empty native playback queue is required.");
            return;
        }
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null || service.getPlayer() == null) {
            call.reject("Native playback is not active.");
            return;
        }
        Intent intent = new Intent(getContext(), ZunoPlaybackService.class)
            .setAction(ZunoPlaybackService.ACTION_SET_QUEUE)
            .putExtra("queueJson", tracks.toString())
            .putExtra("startIndex", call.getData().optInt("startIndex", 0));
        try {
            getContext().startService(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not update native queue: " + error.getMessage());
        }
    }

    @PluginMethod
    public void setRepeatMode(PluginCall call) {
        sendStringAction(call, ZunoPlaybackService.ACTION_SET_REPEAT,
            "repeatMode", call.getString("mode", "all"));
    }

    @PluginMethod
    public void setShuffleMode(PluginCall call) {
        sendBooleanAction(call, ZunoPlaybackService.ACTION_SET_SHUFFLE,
            "enabled", call.getData().optBoolean("enabled", false));
    }

    @PluginMethod
    public void pause(PluginCall call) {
        sendAction(call, ZunoPlaybackService.ACTION_PAUSE);
    }

    @PluginMethod
    public void resume(PluginCall call) {
        sendAction(call, ZunoPlaybackService.ACTION_RESUME);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        sendAction(call, ZunoPlaybackService.ACTION_STOP);
    }

    private void sendAction(PluginCall call, String action) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null) {
            call.resolve();
            return;
        }
        Intent intent = new Intent(getContext(), ZunoPlaybackService.class).setAction(action);
        try {
            getContext().startService(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Native playback command failed: " + error.getMessage());
        }
    }

    private void sendStringAction(PluginCall call, String action, String key, String value) {
        sendActionWithExtra(call, new Intent(getContext(), ZunoPlaybackService.class)
            .setAction(action).putExtra(key, value));
    }

    private void sendBooleanAction(PluginCall call, String action, String key, boolean value) {
        sendActionWithExtra(call, new Intent(getContext(), ZunoPlaybackService.class)
            .setAction(action).putExtra(key, value));
    }

    private void sendActionWithExtra(PluginCall call, Intent intent) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null || service.getPlayer() == null) {
            call.resolve();
            return;
        }
        try {
            getContext().startService(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Native playback command failed: " + error.getMessage());
        }
    }

    @PluginMethod
    public void seek(PluginCall call) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null || service.getPlayer() == null) {
            call.reject("Native playback is not active.");
            return;
        }
        long positionMs = call.getData().optLong("positionMs", 0L);
        service.getPlayer().seekTo(Math.max(0L, positionMs));
        call.resolve();
    }

    @PluginMethod
    public void setPlaybackRate(PluginCall call) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null || service.getPlayer() == null) {
            call.resolve();
            return;
        }
        double requestedRate = call.getData().optDouble("rate", 1.0);
        float rate = (float) Math.max(0.5, Math.min(2.0, requestedRate));
        service.getPlayer().setPlaybackParameters(new PlaybackParameters(rate));
        call.resolve();
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        if (service == null || service.getPlayer() == null) {
            call.resolve();
            return;
        }
        double requestedVolume = call.getData().optDouble("volume", 1.0);
        float volume = (float) Math.max(0.0, Math.min(1.0, requestedVolume));
        service.getPlayer().setVolume(volume);
        call.resolve();
    }

    @PluginMethod
    public void setBassBoost(PluginCall call) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        double requestedLevel = call.getData().optDouble("level", 0.0);
        if (service != null) {
            service.setBassBoost((float) Math.max(0.0, Math.min(1.0, requestedLevel)));
        }
        call.resolve();
    }

    @PluginMethod
    public void getState(PluginCall call) {
        ZunoPlaybackService service = ZunoPlaybackService.getInstance();
        ExoPlayer player = service == null ? null : service.getPlayer();
        JSObject state = new JSObject();
        state.put("isServiceCreated", service != null);
        state.put("hasPlayer", player != null);
        state.put("isPlaying", player != null && player.isPlaying());
        state.put("playWhenReady", player != null && player.getPlayWhenReady());
        state.put("isLoading", player != null && player.isLoading());
        state.put("isEnded", player != null && player.getPlaybackState() == Player.STATE_ENDED);
        state.put("isForegroundService", service != null && service.isPlaybackOngoing());
        state.put("positionMs", player == null ? 0L : player.getCurrentPosition());
        long duration = player == null ? 0L : player.getDuration();
        state.put("durationMs", duration < 0L ? 0L : duration);
        if (player != null && player.getCurrentMediaItem() != null) {
            MediaItem currentItem = player.getCurrentMediaItem();
            state.put("currentMediaId", currentItem.mediaId);
            MediaMetadata metadata = currentItem.mediaMetadata;
            state.put("currentTitle", metadata.title == null ? "" : metadata.title.toString());
            state.put("currentArtist", metadata.artist == null ? "" : metadata.artist.toString());
            state.put("currentAlbum", metadata.albumTitle == null ? "" : metadata.albumTitle.toString());
            state.put("currentArtworkUrl", metadata.artworkUri == null ? "" : metadata.artworkUri.toString());
        } else {
            state.put("currentMediaId", "");
            state.put("currentTitle", "");
            state.put("currentArtist", "");
            state.put("currentAlbum", "");
            state.put("currentArtworkUrl", "");
        }
        if (player != null && player.getPlayerError() != null) {
            state.put("errorMessage", player.getPlayerError().getMessage());
        }
        call.resolve(state);
    }
}
`;

fs.writeFileSync(path.join(nativePackagePath, 'ZunoPlaybackService.java'), serviceSource);
fs.writeFileSync(path.join(nativePackagePath, 'ZunoPlaybackPlugin.java'), pluginSource);

const downloadEngineSource = `package ${appId}.nativeplayback;

import android.content.Context;
import android.net.Uri;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.cache.Cache;
import androidx.media3.datasource.cache.CacheDataSink;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.NoOpCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.exoplayer.offline.DefaultDownloadIndex;
import androidx.media3.exoplayer.offline.DefaultDownloaderFactory;
import androidx.media3.exoplayer.offline.DownloadManager;
import androidx.media3.exoplayer.offline.DownloadRequest;
import androidx.media3.exoplayer.offline.Downloader;
import androidx.media3.exoplayer.offline.DownloaderFactory;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Persistent Media3 download cache. Each queued item is resolved again immediately
 * before downloading because YouTube's signed GoogleVideo URLs expire.
 */
public final class ZunoDownloadEngine {
    private static final ExecutorService DOWNLOAD_EXECUTOR = Executors.newFixedThreadPool(2);
    private static volatile StandaloneDatabaseProvider databaseProvider;
    private static volatile SimpleCache downloadCache;
    private static volatile DownloadManager downloadManager;

    private ZunoDownloadEngine() {}

    public static synchronized DownloadManager getDownloadManager(Context context) {
        if (downloadManager != null) return downloadManager;
        Context app = context.getApplicationContext();
        databaseProvider = new StandaloneDatabaseProvider(app);
        downloadCache = new SimpleCache(
            new File(app.getFilesDir(), "zuno-offline-audio"),
            new NoOpCacheEvictor(),
            databaseProvider
        );
        DownloaderFactory resolvingFactory = request -> createDownloader(app, request);
        downloadManager = new DownloadManager(
            app,
            new DefaultDownloadIndex(databaseProvider, "zuno_offline_downloads"),
            resolvingFactory
        );
        downloadManager.setMaxParallelDownloads(2);
        downloadManager.setMinRetryCount(3);
        return downloadManager;
    }

    public static Cache getDownloadCache(Context context) {
        getDownloadManager(context);
        return downloadCache;
    }

    public static DataSource.Factory createPlaybackDataSource(
        Context context,
        String userAgent,
        Map<String, String> headers
    ) {
        DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
            .setUserAgent(userAgent == null || userAgent.isEmpty()
                ? "ZUNO Music Android" : userAgent)
            .setAllowCrossProtocolRedirects(true)
            .setDefaultRequestProperties(headers == null ? new HashMap<>() : headers);
        return new CacheDataSource.Factory()
            .setCache(getDownloadCache(context))
            .setUpstreamDataSourceFactory(new DefaultDataSource.Factory(context, httpFactory))
            .setCacheWriteDataSinkFactory(null)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
    }

    private static Downloader createDownloader(Context context, DownloadRequest original) {
        try {
            JSONObject track = new JSONObject(new String(original.data, StandardCharsets.UTF_8));
            String videoId = track.optString("providerTrackId", "");
            if (!videoId.matches("[A-Za-z0-9_-]{11}")) {
                throw new IOException("Saved YouTube video ID is invalid.");
            }
            JSONObject resolved = YoutubeAudioResolver.resolveForDownload(context, videoId)
                .get(90, TimeUnit.SECONDS);
            String url = resolved.optString("url", "");
            Uri uri = Uri.parse(url);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(java.util.Locale.ROOT);
            if (!"https".equalsIgnoreCase(uri.getScheme()) ||
                !(host.equals("googlevideo.com") || host.endsWith(".googlevideo.com"))) {
                throw new IOException("The download resolver did not return a valid GoogleVideo audio URL.");
            }

            Map<String, String> requestHeaders = new HashMap<>();
            JSONObject rawHeaders = resolved.optJSONObject("requestHeaders");
            if (rawHeaders != null) {
                Iterator<String> names = rawHeaders.keys();
                while (names.hasNext()) {
                    String name = names.next();
                    String value = rawHeaders.optString(name, "");
                    String lower = name.toLowerCase(java.util.Locale.ROOT);
                    if (name.isEmpty() || value.isEmpty() ||
                        lower.equals("user-agent") || lower.equals("host") ||
                        lower.equals("connection") || lower.equals("content-length") ||
                        name.indexOf('\\r') >= 0 || name.indexOf('\\n') >= 0 ||
                        value.indexOf('\\r') >= 0 || value.indexOf('\\n') >= 0) {
                        continue;
                    }
                    requestHeaders.put(name, value);
                }
            }
            String userAgent = resolved.optString("userAgent", "ZUNO Music Android");
            DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
                .setUserAgent(userAgent)
                .setAllowCrossProtocolRedirects(true)
                .setDefaultRequestProperties(requestHeaders);
            DataSource.Factory upstream = new DefaultDataSource.Factory(context, httpFactory);
            CacheDataSource.Factory cacheFactory = new CacheDataSource.Factory()
                .setCache(getDownloadCache(context))
                .setUpstreamDataSourceFactory(upstream)
                .setCacheWriteDataSinkFactory(
                    new CacheDataSink.Factory()
                        .setCache(getDownloadCache(context))
                        .setBufferSize(256 * 1024)
                )
                .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);

            DownloadRequest freshRequest = new DownloadRequest.Builder(original.id, uri)
                .setMimeType(resolved.optString("mimeType", "audio/mp4"))
                .setCustomCacheKey(original.customCacheKey == null ? original.id : original.customCacheKey)
                .setData(original.data)
                .build();
            return new DefaultDownloaderFactory(cacheFactory, DOWNLOAD_EXECUTOR)
                .createDownloader(freshRequest);
        } catch (Exception error) {
            throw new IllegalStateException("Could not prepare the YouTube Music offline download.", error);
        }
    }
}
`;

const downloadServiceSource = `package ${appId}.nativeplayback;

import android.app.Notification;
import android.content.Intent;
import androidx.annotation.Nullable;
import androidx.media3.exoplayer.offline.Download;
import androidx.media3.exoplayer.offline.DownloadManager;
import androidx.media3.exoplayer.offline.DownloadService;
import androidx.media3.exoplayer.scheduler.PlatformScheduler;
import androidx.media3.exoplayer.scheduler.Scheduler;
import ${appId}.R;
import java.util.List;

public final class ZunoDownloadService extends DownloadService {
    public static final String CHANNEL_ID = "zuno_offline_downloads";
    private static final int NOTIFICATION_ID = 2002;
    private static final int JOB_ID = 2003;

    public ZunoDownloadService() {
        super(NOTIFICATION_ID, 1000L, CHANNEL_ID, R.string.zuno_downloading, 0);
    }

    @Override
    protected DownloadManager getDownloadManager() {
        return ZunoDownloadEngine.getDownloadManager(this);
    }

    @Nullable
    @Override
    protected Scheduler getScheduler() {
        return new PlatformScheduler(this, JOB_ID);
    }

    @Override
    protected Notification getForegroundNotification(
        List<Download> downloads,
        int notMetRequirements
    ) {
        int active = 0;
        int progress = 0;
        boolean hasProgress = false;
        for (Download download : downloads) {
            if (download.state == Download.STATE_REMOVING) continue;
            active++;
            float value = download.getPercentDownloaded();
            if (value >= 0) {
                progress += Math.round(value);
                hasProgress = true;
            }
        }
        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(getString(R.string.zuno_downloading))
            .setContentText(active == 1 ? "1 parça indiriliyor" : active + " parça indiriliyor")
            .setOngoing(true)
            .setShowWhen(false);
        if (active > 0) {
            builder.setProgress(Math.max(1, active * 100), progress, !hasProgress);
        }
        return builder.build();
    }
}
`;

fs.writeFileSync(path.join(nativePackagePath, 'ZunoDownloadEngine.java'), downloadEngineSource);
fs.writeFileSync(path.join(nativePackagePath, 'ZunoDownloadService.java'), downloadServiceSource);
const downloadStringsPath = path.resolve('android/app/src/main/res/values/zuno-download-strings.xml');
fs.mkdirSync(path.dirname(downloadStringsPath), { recursive: true });
fs.writeFileSync(downloadStringsPath,
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="zuno_downloading">ZUNO Music — parçalar indiriliyor</string>
</resources>
`
);


const resolverSource = `package __APP_ID__.nativeplayback

import android.content.Context
import android.net.ConnectivityManager
import android.util.Log
import java.security.MessageDigest
import java.util.TimeZone
import java.util.concurrent.CompletableFuture
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiAudioQuality
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiNetworkConfiguration
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiResolutionPriority
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiResolver
import moe.rukamori.archivetune.morideobfuscator.youtubei.YoutubeiStreamRequest
import moe.rukamori.archivetune.utils.potoken.BotGuardTokenGenerator
import okhttp3.Dns
import org.json.JSONObject

/**
 * ArchiveTune's native YouTube audio path:
 * - obtains YouTube Music visitorData from sw.js_data
 * - generates a BotGuard session token and a video-bound PoToken
 * - resolves the MWEB audio format and applies its GVS token
 * - returns the real GoogleVideo stream to the existing Media3 service
 */
object YoutubeAudioResolver {
    private const val TAG = "ZunoYoutubeResolver"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile
    private var resolver: YoutubeiResolver? = null

    private fun getResolver(context: Context): YoutubeiResolver {
        resolver?.let { return it }
        synchronized(this) {
            resolver?.let { return it }
            val appContext = context.applicationContext
            return YoutubeiResolver(
                context = appContext,
                diagnostics = { message -> Log.d(TAG, message) },
            ) {
                YoutubeiNetworkConfiguration(
                    proxy = null,
                    proxyUsername = null,
                    proxyPassword = null,
                    dns = Dns.SYSTEM,
                    networkIdentity = YoutubePlaybackAuth.networkIdentity(appContext),
                )
            }.also { resolver = it }
        }
    }

    @JvmStatic
    fun resolve(context: Context, videoId: String): CompletableFuture<JSONObject> =
        resolveInternal(context, videoId, false)

    @JvmStatic
    fun resolveForDownload(context: Context, videoId: String): CompletableFuture<JSONObject> =
        resolveInternal(context, videoId, true)

    private fun resolveInternal(
        context: Context,
        videoId: String,
        forDownload: Boolean,
    ): CompletableFuture<JSONObject> {
        val result = CompletableFuture<JSONObject>()
        scope.launch {
            try {
                require(videoId.matches(Regex("[A-Za-z0-9_-]{11}"))) {
                    "A valid YouTube video ID is required."
                }
                val appContext = context.applicationContext
                val connectivity = appContext.getSystemService(ConnectivityManager::class.java)
                var lastResolutionFailure: Throwable? = null
                for (attempt in 0..1) {
                    try {
                        // Rebuild the anonymous visitor session and BotGuard minter
                        // after a rejected player response. YouTube Music commonly
                        // returns HTTP 400 for stale/mismatched playback tokens;
                        // the first response must not permanently fail the track.
                        val (visitorData, tokens) = YoutubePlaybackAuth.mintTokens(appContext, videoId)
                        val request = YoutubeiStreamRequest(
                            mediaId = videoId,
                            quality = YoutubeiAudioQuality.HIGH,
                            networkMetered = connectivity?.isActiveNetworkMetered ?: true,
                            authFingerprint = sha1(visitorData),
                            visitorData = visitorData,
                            sessionPoToken = tokens.sessionToken,
                            videoPoToken = tokens.playerToken,
                            language = "en",
                            location = "AZ",
                            timezone = TimeZone.getDefault().id,
                        )
                        val stream = getResolver(appContext).resolve(
                            request = request,
                            priority = if (forDownload) {
                                YoutubeiResolutionPriority.BACKGROUND
                            } else {
                                YoutubeiResolutionPriority.FOREGROUND
                            },
                            videoPoTokenProvider = { replacementMediaId ->
                                YoutubePlaybackAuth.mintPlayerToken(
                                    context = appContext,
                                    videoId = replacementMediaId,
                                    visitorData = visitorData,
                                )
                            },
                        )
                        val headers = JSONObject()
                        stream.requestHeaders.forEach { (name, value) -> headers.put(name, value) }
                        val userAgent = stream.requestHeaders.entries
                            .firstOrNull { it.key.equals("User-Agent", ignoreCase = true) }
                            ?.value
                            ?: "com.google.android.youtube/21.03.36 (Linux; Android 16)"
                        result.complete(
                            JSONObject()
                                .put("url", stream.url)
                                .put("mimeType", stream.mimeType)
                                .put("bitrate", stream.bitrate)
                                .put("userAgent", userAgent)
                                .put("requestHeaders", headers)
                                .put("expiresAtMs", stream.expiresAtMs)
                                .put("formatId", stream.formatId)
                                .put("sampleRate", stream.sampleRate ?: JSONObject.NULL)
                                .put("contentLength", stream.contentLength),
                        )
                        return@launch
                    } catch (cancellation: CancellationException) {
                        throw cancellation
                    } catch (failure: Exception) {
                        lastResolutionFailure = failure
                        if (attempt == 0) {
                            Log.w(TAG, "ArchiveTune resolver failed once; refreshing visitorData and BotGuard tokens", failure)
                            BotGuardTokenGenerator.invalidateAll()
                            YoutubePlaybackAuth.visitorData(appContext, forceRefresh = true)
                        }
                    }
                }
                throw lastResolutionFailure ?: IllegalStateException("ArchiveTune playback resolver returned no stream")
            } catch (failure: Throwable) {
                Log.e(TAG, "ArchiveTune YouTube playback resolution failed", failure)
                result.completeExceptionally(failure)
            }
        }
        return result
    }

    private fun sha1(value: String): String =
        MessageDigest.getInstance("SHA-1")
            .digest(value.toByteArray(Charsets.UTF_8))
            .joinToString("") { byte -> "%02x".format(byte.toInt() and 0xff) }
}
`.replaceAll('__APP_ID__', appId);

fs.writeFileSync(path.join(nativePackagePath, 'YoutubeAudioResolver.kt'), resolverSource);

const mainActivityPath = path.resolve('android/app/src/main/java', ...appId.split('.'), 'MainActivity.java');
if (!fs.existsSync(mainActivityPath)) {
  throw new Error('Could not locate generated Android MainActivity.java for native playback registration.');
}
let mainActivity = fs.readFileSync(mainActivityPath, 'utf8');
const pluginImport = `import ${appId}.nativeplayback.ZunoPlaybackPlugin;`;
if (!mainActivity.includes(pluginImport)) {
  const packageEnd = mainActivity.indexOf('\n');
  mainActivity = mainActivity.slice(0, packageEnd + 1) + `\n${pluginImport}\n` + mainActivity.slice(packageEnd + 1);
}
if (!mainActivity.includes('registerPlugin(ZunoPlaybackPlugin.class)')) {
  const classOpen = mainActivity.indexOf('{', mainActivity.indexOf('class MainActivity'));
  const classClose = mainActivity.lastIndexOf('}');
  if (classOpen < 0 || classClose < classOpen) throw new Error('Could not patch generated MainActivity class.');
  const onCreate = `
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(ZunoPlaybackPlugin.class);
        super.onCreate(savedInstanceState);
    }
`;
  mainActivity = mainActivity.slice(0, classOpen + 1) + onCreate + mainActivity.slice(classClose);
}
fs.writeFileSync(mainActivityPath, mainActivity);

const resourceRoot = path.resolve('android/app/src/main/res');
const writeResource = (relativePath, source) => {
  const destination = path.join(resourceRoot, relativePath);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, source);
};

// Native Android launcher icon. The silver waveform is derived from the ZUNO Music SVG mark.
const foregroundIcon = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="512" android:viewportHeight="512">
    <group android:scaleX="0.76" android:scaleY="0.76" android:pivotX="256" android:pivotY="256">
        <path android:fillColor="#090B0C"
            android:pathData="M256,49 A207,207 0,1 1,255.9 49 Z" />
        <path android:fillColor="#171B1D" android:strokeColor="#BFC5C7" android:strokeWidth="18"
            android:pathData="M256,84 A166,166 0,1 1,255.9 84 Z" />
        <path android:fillColor="#00000000" android:strokeColor="#E7EAEB"
            android:strokeWidth="35" android:strokeLineCap="round" android:strokeLineJoin="round"
            android:pathData="M87,262 C102,298 122,313 149,312 C187,311 201,268 217,234 C233,199 251,198 265,238 C277,274 287,329 309,343 C334,359 351,305 364,252 C374,211 387,180 408,183 C435,187 452,228 459,261" />
        <path android:fillColor="#00000000" android:strokeColor="#FFFFFF"
            android:strokeAlpha="0.38" android:strokeWidth="3" android:strokeLineCap="round"
            android:pathData="M87,246 C102,282 122,297 149,296 C187,295 201,252 217,218 C233,183 251,182 265,222 C277,258 287,313 309,327 C334,343 351,289 364,236 C374,195 387,164 408,167 C435,171 452,212 459,245" />
    </group>
</vector>
`;
const adaptiveIcon = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/zuno_icon_background" />
    <foreground android:drawable="@drawable/zuno_icon_foreground" />
</adaptive-icon>
`;
writeResource('drawable/zuno_icon_foreground.xml', foregroundIcon);
writeResource('values/zuno_icon_background.xml', `<?xml version="1.0" encoding="utf-8"?>
<resources><color name="zuno_icon_background">#090B0C</color></resources>
`);
writeResource('mipmap-anydpi-v26/ic_launcher.xml', adaptiveIcon);
writeResource('mipmap-anydpi-v26/ic_launcher_round.xml', adaptiveIcon);

fs.writeFileSync(manifestPath, manifest);

console.log(`Prepared ZUNO Music Android package v${versionName} (versionCode ${versionCode}).`);
console.log('Installed Android deep links, adaptive launcher icons, and Media3 background playback service.');
console.log(keystorePath ? 'Release signing configuration enabled.' : 'No release keystore detected; debug build only.');
