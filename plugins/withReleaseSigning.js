/**
 * Expo config plugin: makes `./gradlew assembleRelease` sign with YOUR keystore
 * instead of the debug key. Runs on every `expo prebuild`, so android/ can be regenerated safely.
 *
 * Reads (env vars or ~/.gradle/gradle.properties):
 *   DEPTHIFY_KEYSTORE_FILE      absolute path to depthify-release.jks
 *   DEPTHIFY_KEYSTORE_PASSWORD
 *   DEPTHIFY_KEY_ALIAS
 *   DEPTHIFY_KEY_PASSWORD
 * If they are missing, the release build falls back to the debug key (installable, fine for testing).
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// depthify-release-signing';

const SIGNING_BLOCK = `
        release {
            ${MARKER}
            def ksFile = System.getenv("DEPTHIFY_KEYSTORE_FILE") ?: findProperty("DEPTHIFY_KEYSTORE_FILE")
            if (ksFile && file(ksFile).exists()) {
                storeFile file(ksFile)
                storePassword System.getenv("DEPTHIFY_KEYSTORE_PASSWORD") ?: findProperty("DEPTHIFY_KEYSTORE_PASSWORD")
                keyAlias System.getenv("DEPTHIFY_KEY_ALIAS") ?: findProperty("DEPTHIFY_KEY_ALIAS")
                keyPassword System.getenv("DEPTHIFY_KEY_PASSWORD") ?: findProperty("DEPTHIFY_KEY_PASSWORD")
            } else {
                storeFile file('debug.keystore')
                storePassword 'android'
                keyAlias 'androiddebugkey'
                keyPassword 'android'
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes(MARKER)) return cfg;

    // 1) add a `release` signing config next to the template's `debug` one
    gradle = gradle.replace(
      /signingConfigs\s*\{\s*\n(\s*)debug\s*\{/,
      (m) => m.replace(/debug\s*\{/, `${SIGNING_BLOCK.trim()}\n        debug {`)
    );

    // 2) make the release buildType use it (template points release at signingConfigs.debug)
    gradle = gradle.replace(
      /(release\s*\{[^}]*?)signingConfig\s+signingConfigs\.debug/,
      '$1signingConfig signingConfigs.release'
    );

    cfg.modResults.contents = gradle;
    return cfg;
  });
};
