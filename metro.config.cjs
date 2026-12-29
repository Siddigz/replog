const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Other copies of the project and build caches, which would be mistaken for parts of the app. Only those inside this
// folder, since this copy can itself be in such a folder.
const here = __dirname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const others = new RegExp(`^${here}/(\\.gradle-home|\\.android-home|\\.wrangler)/`);
config.resolver.blockList = [config.resolver.blockList ?? []].flat().concat(others);

// The screen that shows every piece is for development. Leaving out the file leaves out its address too.
if (process.env.NODE_ENV === 'production') config.resolver.blockList.push(new RegExp(`^${here}/src/app/pieces\\.tsx$`));

module.exports = config;
