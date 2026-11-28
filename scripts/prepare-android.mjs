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

// Keep the Media3 implementation in real, reviewable source files instead of
// embedding hundreds of lines of Java in this build-preparation script.
const nativeJavaTemplateDirectory = path.resolve(
  'native/android/src/main/java/__APP_ID__/nativeplayback',
);
const nativeJavaTemplateFiles = [
  'ZunoPlaybackService.java',
  'ZunoPlaybackPlugin.java',
  'ZunoDownloadEngine.java',
  'ZunoDownloadService.java',
];
for (const filename of nativeJavaTemplateFiles) {
  const templatePath = path.join(nativeJavaTemplateDirectory, filename);
  if (!fs.existsSync(templatePath)) {
    throw new Error(`Native playback source is missing: ${templatePath}`);
  }
  const renderedSource = fs.readFileSync(templatePath, 'utf8')
    .replaceAll('__APP_ID__', appId);
  fs.writeFileSync(path.join(nativePackagePath, filename), renderedSource);
}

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
