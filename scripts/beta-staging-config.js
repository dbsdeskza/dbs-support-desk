'use strict';

// Opt-in staging configuration check for the dbs360-support beta worktree.
// Not wired into package.json scripts, the default launch, or any demo launcher.
// It validates the shared staging config and prints a summary without secrets.
// It does not start the app: the beta launch guard in main.js stays in place.
//
//   node scripts\\beta-staging-config.js
//   node scripts\\beta-staging-config.js --config <path to staging web config>

const path = require('node:path');

const APP = 'dbs360-support';
const shared = require(path.resolve(__dirname, '..', '..', 'staging-local', 'staging-connection.js'));

function loadBetaStagingConfig(options) {
  return shared.loadStagingConfig(options);
}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--config' && argv[i + 1]) {
      options.configPath = argv[++i];
    } else {
      throw new shared.StagingConfigError('Staging configuration refused: unknown argument.');
    }
  }
  return options;
}

if (require.main === module) {
  try {
    const loaded = loadBetaStagingConfig(parseArgs(process.argv.slice(2)));
    console.log(JSON.stringify({
      app: APP,
      ...shared.describeStagingConfig(loaded),
      note: 'Staging config validated locally. The app was not started, and nothing was deployed.'
    }, null, 2));
  } catch (error) {
    console.error('[' + APP + ' staging] ' + (error && error.message ? error.message : 'failed'));
    process.exitCode = 1;
  }
}

module.exports = { loadBetaStagingConfig };
