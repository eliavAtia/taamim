const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// 1. Watch shared packages and workspace root
config.watchFolders = [monorepoRoot];

// 2. Resolve node_modules from both mobile workspace and monorepo root
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

// 3. Explicitly map @taamim/shared-types to packages/shared-types
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules || {}),
  '@taamim/shared-types': path.resolve(monorepoRoot, 'packages/shared-types'),
};

module.exports = config;
