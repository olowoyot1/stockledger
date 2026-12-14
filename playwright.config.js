'use strict';

const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  testMatch: 'stock-edit.ui.spec.js',
  use: {
    baseURL: 'http://127.0.0.1:4175',
    browserName: 'chromium',
    headless: true
  },
  webServer: {
    command: 'node tests/static-server.js',
    url: 'http://127.0.0.1:4175',
    reuseExistingServer: !process.env.CI
  }
});
