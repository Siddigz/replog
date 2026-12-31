const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// A folder that starts with a dot holds other copies of the project or build caches, which would be mistaken for parts of
// the app. Only those at the top of this folder, since this copy can itself be in such a folder.
const here = __dirname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const others = new RegExp(`^${here}/\\.[^/]+/`);
config.resolver.blockList = [config.resolver.blockList ?? []].flat().concat(others);

// The screen that shows every piece is for development. Leaving out the file leaves out its address too.
if (process.env.NODE_ENV === 'production') config.resolver.blockList.push(new RegExp(`^${here}/src/app/pieces\\.tsx$`));

module.exports = config;
