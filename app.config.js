// Extends app.json so CI can stamp the version from the git tag:
//   APP_VERSION=1.2.0  -> versionName "1.2.0"
//   VERSION_CODE=17    -> versionCode 17 (must increase on every release for updates to install)
module.exports = ({ config }) => ({
  ...config,
  version: process.env.APP_VERSION || config.version,
  android: {
    ...config.android,
    versionCode: process.env.VERSION_CODE ? Number(process.env.VERSION_CODE) : config.android.versionCode,
  },
});
