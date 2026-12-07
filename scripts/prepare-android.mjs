import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const appGradlePath = path.resolve('android/app/build.gradle');
const manifestPath = path.resolve('android/app/src/main/AndroidManifest.xml');

if (!fs.existsSync(appGradlePath) || !fs.existsSync(manifestPath)) {
  throw new Error('Capacitor Android project was not generated before prepare-android.');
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

// Use the Android Gradle toolchain for the Media3 service.
const rootGradlePath = path.resolve('android/build.gradle');
let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
rootGradle = rootGradle.replace(
  /com\.android\.tools\.build:gradle:[0-9.]+/,
  'com.android.tools.build:gradle:9.5.1',
);

const rootBuildscript = locateBlock(rootGradle, /buildscript\s*\{/);
const rootBuildscriptDependencies = rootBuildscript
  ? locateBlock(rootGradle, /dependencies\s*\{/, rootBuildscript.open + 1)
  : null;
if (!rootBuildscriptDependencies) {
  throw new Error('Could not find the root Gradle buildscript dependencies for built-in Kotlin.');
}
if (!rootGradle.includes('kotlin-gradle-plugin:2.4.21')) {
  rootGradle = rootGradle.slice(0, rootBuildscriptDependencies.close)
    + "\n        classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21'\n"
    + rootGradle.slice(rootBuildscriptDependencies.close);
}

// AGP 9.5 provides built-in Kotlin support; no external Kotlin plugin is applied.

fs.writeFileSync(rootGradlePath, rootGradle);

const wrapperPropertiesPath = path.resolve('android/gradle/wrapper/gradle-wrapper.properties');
let wrapperProperties = fs.readFileSync(wrapperPropertiesPath, 'utf8');
wrapperProperties = wrapperProperties.replace(
  /distributionUrl=.*gradle-[0-9.]+-(?:all|bin)\.zip/,
  'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.7.0-bin.zip',
);
fs.writeFileSync(wrapperPropertiesPath, wrapperProperties);

const variablesPath = path.resolve('android/variables.gradle');
let variables = fs.readFileSync(variablesPath, 'utf8');
variables = variables.replace(/compileSdkVersion\s*=\s*\d+/, 'compileSdkVersion = 37');
variables = variables.replace(/minSdkVersion\s*=\s*\d+/, 'minSdkVersion = 26');
fs.writeFileSync(variablesPath, variables);

let gradle = fs.readFileSync(appGradlePath, 'utf8');

const compileSdkAssignment = /compileSdk\s*=\s*rootProject\.ext\.compileSdkVersion/;
if (compileSdkAssignment.test(gradle)) {
  gradle = gradle.replace(compileSdkAssignment, 'compileSdk = 37');
} else if (!/compileSdk\s*=\s*37/.test(gradle)) {
  const androidConfigForSdk = locateBlock(gradle, /android\s*\{/);
  if (!androidConfigForSdk) throw new Error('Could not locate Android configuration to set compileSdk 37.');
  gradle = gradle.slice(0, androidConfigForSdk.open + 1)
    + "\n    compileSdk = 37\n"
    + gradle.slice(androidConfigForSdk.open + 1);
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

if (!gradle.includes('com.jakewharton.timber:timber')) {
  const botGuardDependencies = `
    implementation "com.squareup.okhttp3:okhttp:4.12.0"
    implementation "com.jakewharton.timber:timber:5.0.1"
    implementation "androidx.collection:collection:1.5.0"
    implementation "androidx.annotation:annotation:1.9.1"
    implementation "org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2"
`;
  gradle = gradle.slice(0, dependenciesBlock.close) + botGuardDependencies + gradle.slice(dependenciesBlock.close);
}


// AGP 9 rejects the legacy ProGuard default file because it disables R8 optimizations.
gradle = gradle.replace(
  /getDefaultProguardFile\(\s*['"]proguard-android\.txt['"]\s*\)/g,
  "getDefaultProguardFile('proguard-android-optimize.txt')",
);


// Kotlin compilation is supplied by AGP 9 built-in Kotlin support.

const resolverCommit = '6aa25ae22ed40db52fa235000db358fb85234d51';
const resolverSourceDirectory = path.resolve('android/.zuno-obfuscator-source');
const resolverModuleDirectory = path.resolve('android/zuno-obfuscator');
fs.rmSync(resolverSourceDirectory, { recursive: true, force: true });
fs.rmSync(resolverModuleDirectory, { recursive: true, force: true });
execFileSync('git', [
  'clone', '--quiet', '--no-checkout', '--filter=blob:none',
  'https://github.com/rukamori/morideobfuscator.git',
  resolverSourceDirectory,
], { stdio: 'inherit' });
execFileSync('git', [
  '-C', resolverSourceDirectory, 'fetch', '--quiet', '--depth=1', 'origin', resolverCommit,
], { stdio: 'inherit' });
execFileSync('git', [
  '-C', resolverSourceDirectory, 'checkout', '--quiet', '--detach', resolverCommit,
], { stdio: 'inherit' });

// Build a small, pinned YouTube.js client fallback into the Android QuickJS
// bundle. Some videos expose no direct audio format to one client while a
// different first-party client still returns a supported audio stream.
const resolverJavascriptDirectory = path.join(resolverSourceDirectory, 'javascript');
const resolverEntryPath = path.join(resolverJavascriptDirectory, 'src/index.js');
let resolverEntry = fs.readFileSync(resolverEntryPath, 'utf8');
const originalClientDeclaration = `const ANONYMOUS_CLIENT = "MWEB";
const ANONYMOUS_DIRECT_CLIENT = "VISIONOS";`;
const fallbackClientDeclaration = `const ANONYMOUS_CLIENTS = [
  "MWEB",
  "VISIONOS",
  "ANDROID_MUSIC",
  "ANDROID_VR",
  "WEB",
  "iOS",
];
// Keep the original identifiers as compatibility aliases: the pinned resolver
// references ANONYMOUS_CLIENT outside the selection block as well.
const ANONYMOUS_CLIENT = ANONYMOUS_CLIENTS[0];
const ANONYMOUS_DIRECT_CLIENT = ANONYMOUS_CLIENTS[1];`;
if (!resolverEntry.includes(originalClientDeclaration)) {
  throw new Error('Pinned YouTube resolver client declaration changed; update the Android fallback patch.');
}
resolverEntry = resolverEntry.replace(originalClientDeclaration, fallbackClientDeclaration);

const originalClientSelection = `    const authenticated = Boolean(normalizedString(request.cookie));
    const clients = authenticated
      ? [AUTHENTICATED_CLIENT]
      : [ANONYMOUS_CLIENT, ANONYMOUS_DIRECT_CLIENT];`;
const fallbackClientSelection = `    const authenticated = Boolean(normalizedString(request.cookie));
    const clients = authenticated ? [AUTHENTICATED_CLIENT] : ANONYMOUS_CLIENTS;`;
if (!resolverEntry.includes(originalClientSelection)) {
  throw new Error('Pinned YouTube resolver client selection changed; update the Android fallback patch.');
}
resolverEntry = resolverEntry.replace(originalClientSelection, fallbackClientSelection);

const originalResolveHelper = `async function resolveWithClients(youtube, request, clients) {
  let primaryFailure;
  for (const client of clients) {
    try {
      return await resolveWithClient(youtube, request, client);
    } catch (error) {
      if (!primaryFailure) {
        if (failureKind(error) !== "NO_FORMAT") throw error;
        primaryFailure = error;
        continue;
      }
      if (TRANSIENT_FAILURE_KINDS.has(failureKind(error))) throw error;
      primaryFailure.message = \`\${primaryFailure.message}; \${client}: \${failureMessage(error)}\`;
      if (failureKind(error) !== "NO_FORMAT") break;
    }
  }
  throw primaryFailure;
}`;
const fallbackResolveHelper = `async function resolveWithClients(youtube, request, clients) {
  let primaryFailure;
  for (const client of clients) {
    try {
      return await resolveWithClient(youtube, request, client);
    } catch (error) {
      const kind = failureKind(error);
      const httpStatus = httpStatusOf(error);
      const retryableHttp = kind === "HTTP" && [400, 403, 429, 500, 503].includes(httpStatus);
      const retryable = kind === "NO_FORMAT" || kind === "DECIPHER" || kind === "PO_TOKEN" || kind === "UNAVAILABLE" || retryableHttp;
      if (!retryable) throw error;
      if (!primaryFailure) {
        primaryFailure = error;
      } else {
        primaryFailure.message = String(primaryFailure.message || "YouTube audio stream unavailable")
          + "; " + client + ": " + failureMessage(error);
      }
    }
  }
  if (primaryFailure) throw primaryFailure;
  throw new Error("No compatible YouTube audio client is available.");
}`;
if (!resolverEntry.includes(originalResolveHelper)) {
  throw new Error('Pinned YouTube client fallback helper changed; update the Android fallback patch.');
}
resolverEntry = resolverEntry.replace(originalResolveHelper, fallbackResolveHelper);
fs.writeFileSync(resolverEntryPath, resolverEntry);

// Regenerate the bundled asset consumed by the Android QuickJS worker.
execFileSync('npm', ['ci', '--no-audit', '--no-fund'], {
  cwd: resolverJavascriptDirectory,
  stdio: 'inherit',
});
execFileSync('npm', ['run', 'bundle'], {
  cwd: resolverJavascriptDirectory,
  stdio: 'inherit',
});

fs.cpSync(
  path.join(resolverSourceDirectory, 'src/main'),
  path.join(resolverModuleDirectory, 'src/main'),
  { recursive: true },
);
fs.copyFileSync(
  path.join(resolverSourceDirectory, 'LICENSE'),
  path.join(resolverModuleDirectory, 'LICENSE'),
);
fs.writeFileSync(path.join(resolverModuleDirectory, 'build.gradle'), `apply plugin: 'com.android.library'

android {
    namespace 'moe.rukamori.archivetune.morideobfuscator'
    compileSdk = 37

    defaultConfig {
        minSdk = 26
    }

    compileOptions {
        sourceCompatibility JavaVersion.VERSION_21
        targetCompatibility JavaVersion.VERSION_21
    }
}

// AGP 9 built-in Kotlin compiles Kotlin files from this additional source directory.
android.sourceSets.named('main') {
    kotlin.directories.add('src/main/kotlin')
}

dependencies {
    implementation 'org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0'
    api 'com.squareup.okhttp3:okhttp:5.5.1'
    implementation 'io.github.dokar3:quickjs-kt:1.0.18'
}
`);

const resolverDependenciesBlock = locateBlock(gradle, /\bdependencies\s*\{/);
if (!resolverDependenciesBlock) {
  throw new Error('Could not locate app dependencies for the native YouTube resolver.');
}
if (!gradle.includes("project(':zuno-obfuscator')")) {
  gradle = gradle.slice(0, resolverDependenciesBlock.close)
    + "\n    implementation project(':zuno-obfuscator')\n"
    + gradle.slice(resolverDependenciesBlock.close);
}

const settingsCandidates = [
  path.resolve('android/settings.gradle'),
  path.resolve('android/settings.gradle.kts'),
];
const settingsPath = settingsCandidates.find((candidate) => fs.existsSync(candidate));
if (!settingsPath) throw new Error('Could not locate Android settings.gradle for the native resolver module.');
let settings = fs.readFileSync(settingsPath, 'utf8');
if (!settings.includes('zuno-obfuscator')) {
  if (settingsPath.endsWith('.kts')) {
    settings += "\ninclude(\":zuno-obfuscator\")\nproject(\":zuno-obfuscator\").projectDir = file(\"zuno-obfuscator\")\n";
  } else {
    settings += "\ninclude ':zuno-obfuscator'\nproject(':zuno-obfuscator').projectDir = file('zuno-obfuscator')\n";
  }
  fs.writeFileSync(settingsPath, settings);
}


// Build the pinned resolver as part of Android preparation.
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

const nativeKotlinTemplateFiles = [
  'ZunoYoutubeResolver.kt',
  'potoken/BotGuardTokenGenerator.kt',
  'potoken/BotGuardHttp.kt',
  'potoken/PoTokenResult.kt',
  'potoken/PoTokenException.kt',
];
for (const filename of nativeKotlinTemplateFiles) {
  const templatePath = path.join(nativeJavaTemplateDirectory, filename);
  if (!fs.existsSync(templatePath)) {
    throw new Error(`Native playback source is missing: ${templatePath}`);
  }
  const renderedSource = fs.readFileSync(templatePath, 'utf8')
    .replaceAll('__APP_ID__', appId);
  const targetPath = path.join(nativePackagePath, filename);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, renderedSource);
}

const nativeAssetTemplateDirectory = path.resolve('native/android/src/main/assets');
const nativeAssetFiles = ['po_token.html'];
const androidAssetDirectory = path.resolve('android/app/src/main/assets');
fs.mkdirSync(androidAssetDirectory, { recursive: true });
for (const filename of nativeAssetFiles) {
  const templatePath = path.join(nativeAssetTemplateDirectory, filename);
  if (!fs.existsSync(templatePath)) {
    throw new Error(`Native playback asset is missing: ${templatePath}`);
  }
  fs.copyFileSync(templatePath, path.join(androidAssetDirectory, filename));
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
        applyZunoImmersiveMode();
    }

    private void applyZunoImmersiveMode() {
        final android.view.View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(
            android.view.View.SYSTEM_UI_FLAG_FULLSCREEN
                | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        );
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
            final android.view.WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.setSystemBarsBehavior(
                    android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
                controller.hide(
                    android.view.WindowInsets.Type.statusBars()
                        | android.view.WindowInsets.Type.navigationBars()
                );
            }
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyZunoImmersiveMode();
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
