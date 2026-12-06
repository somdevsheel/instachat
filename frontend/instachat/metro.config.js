/**
 * Metro config: lets the app import the shared package that the web app
 * also uses (frontend/shared, as `@instachat/shared/...`).
 *
 * - watchFolders: Metro only bundles files under watched folders.
 * - Bare imports made from shared files (react, axios, ...) resolve from
 *   this app, so there is exactly one copy of each library; otherwise
 *   they could pick up the web workspace's copies in the repo root.
 * - Platform files: Metro prefers `foo.native.js` over `foo.js`, which
 *   is how shared code splits web and mobile behaviour.
 */
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const sharedRoot = path.resolve(projectRoot, '../shared');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [...(config.watchFolders || []), sharedRoot];

const appEntry = path.join(projectRoot, 'index.js');
const isBare = (name) => !name.startsWith('.') && !path.isAbsolute(name);

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@instachat/shared' || moduleName.startsWith('@instachat/shared/')) {
    const target = path.join(sharedRoot, moduleName.slice('@instachat/shared'.length) || 'src/index.js');
    return context.resolveRequest(context, target, platform);
  }
  if (isBare(moduleName) && context.originModulePath.startsWith(sharedRoot + path.sep)) {
    return context.resolveRequest({ ...context, originModulePath: appEntry }, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
