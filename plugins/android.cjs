// Settings of the generated Android project that app.json has no words for.
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { withAndroidStyles, withDangerousMod, withGradleProperties } = require('expo/config-plugins');

const BACKGROUND = '#1B2027';

// Android 14 and later, and only the processor type of real phones.
const PROPERTIES = { 'android.minSdkVersion': '34', reactNativeArchitectures: 'arm64-v8a' };

const withProperties = (config) => withGradleProperties(config, (c) => {
  for (const [key, value] of Object.entries(PROPERTIES)) {
    c.modResults = c.modResults.filter((p) => !(p.type === 'property' && p.key === key));
    c.modResults.push({ type: 'property', key, value });
  }
  return c;
});

// Dark from the first moment, before any of the app's own code runs.
const withDarkStart = (config) => withAndroidStyles(config, (c) => {
  const set = (style, name, value) => {
    style.item = (style.item ?? []).filter((item) => item.$.name !== name);
    style.item.push({ $: { name }, _: value });
  };
  for (const [name, item, value] of [
    ['AppTheme', 'android:windowBackground', BACKGROUND],
    // Android otherwise puts a light band behind the navigation buttons.
    ['AppTheme', 'android:enforceNavigationBarContrast', 'false'],
    ['Theme.App.SplashScreen', 'android:windowSplashScreenBackground', BACKGROUND],
  ]) {
    const style = c.modResults.resources.style.find(({ $ }) => $.name === name);
    if (!style) throw new Error(`The style ${name} is missing`);
    if (name === 'AppTheme') style.$.parent = 'Theme.AppCompat.NoActionBar';
    set(style, item, value);
  }
  return c;
});

// The app itself never goes online yet. A debug build must, since it gets its code from the computer, so this
// cannot be among the blocked permissions in app.json.
const withoutInternet = (config) => withDangerousMod(config, ['android', (c) => {
  const folder = join(c.modRequest.platformProjectRoot, 'app/src/release');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'AndroidManifest.xml'), `<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">
  <uses-permission android:name="android.permission.INTERNET" tools:node="remove"/>
</manifest>
`);
  return c;
}]);

module.exports = (config) => withoutInternet(withDarkStart(withProperties(config)));
