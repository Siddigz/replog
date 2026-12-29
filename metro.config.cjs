const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Other copies of the project and build caches, which would be mistaken for parts of the app.
const others = /[/\\](\.gradle-home|\.android-home|\.wrangler)[/\\]/;
config.resolver.blockList = [config.resolver.blockList ?? []].flat().concat(others);

module.exports = config;
