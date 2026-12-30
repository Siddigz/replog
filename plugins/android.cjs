// Settings of the generated Android project that app.json has no words for.
const { withAndroidStyles, withGradleProperties } = require('expo/config-plugins');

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

// The number in app.json is the only one: it is also the name of the version.
const withVersion = (config) => ({ ...config, version: String(config.android.versionCode) });

module.exports = (config) => withDarkStart(withProperties(withVersion(config)));
