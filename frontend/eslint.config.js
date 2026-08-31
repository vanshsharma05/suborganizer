// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*'],
  },
  {
    // scripts/ is Node, not React Native. Without this, every `Buffer` and
    // `__dirname` in the release tooling is a no-undef error against globals
    // that are genuinely defined there, and five permanent errors train you to
    // stop reading lint output.
    files: ['scripts/**/*.js'],
    languageOptions: {
      globals: { Buffer: 'readonly', __dirname: 'readonly', process: 'readonly',
        console: 'readonly', require: 'readonly', module: 'writable' },
    },
  },
]);
