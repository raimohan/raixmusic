/**
 * Mnyelle Music — Config Loader
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const CONFIG_PATH = path.join(__dirname, '..', '..', 'config.yml');

function loadConfig() {
    try {
        const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
        return yaml.load(raw);
    } catch {
        console.warn('[Config] config.yml not found, using defaults.');
        return {
            BOT_NAME: 'Mnyelle Music',
            DEFAULT_PREFIX: '>',
            DEFAULT_VOLUME: 80,
            MAX_VOLUME: 150,
            MAX_QUEUE_SIZE: 500,
            INACTIVITY_TIMEOUT: 120,
            PRESENCES: ['Playing music for you!'],
            BLACKLIST_WORDS: [],
            DOWNLOAD: { MAX_DURATION: 600, DEFAULT_QUALITY: 320 },
        };
    }
}

module.exports = { loadConfig, CONFIG_PATH };
