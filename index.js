/**
 * ╔═══════════════════════════════════════════════════════════╗
 * ║              RaiX Music — Node.js Edition                 ║
 * ║                    v2.0.0 (Lavalink)                      ║
 * ║             Developed by RaiX Development™                ║
 * ╚═══════════════════════════════════════════════════════════╝
 */

require('dotenv').config();
const chalk = require('chalk');

// ASCII Banner
console.log(chalk.hex('#8b5cf6').bold(`
  ╔══════════════════════════════════════════════╗
  ║     ____       _ _  __  __  __         _     ║
  ║    |  _ \\ __ _(_) \\ \\/ / |  \\/  |_   _(_)    ║
  ║    | |_) / _\` | |\\ \\  /  | |\\/| | | | | |    ║
  ║    |  _ < (_| | |/ /  \\  | |  | | |_| |_|    ║
  ║    |_| \\_\\__,_|_/_/\\_\\ |_|  |_|\\__,_(_)    ║
  ║                                              ║
  ║    Node.js Edition v2.0.0  •  Lavalink v4    ║
  ║    discord.gg/5tUh6aktZw                     ║
  ╚══════════════════════════════════════════════╝
`));

console.log(chalk.cyan('══════════════════════════════════════════════════════════'));
console.log(chalk.white('  Starting RaiX Music...'));
console.log(chalk.cyan('══════════════════════════════════════════════════════════\n'));

// Validate token
if (!process.env.TOKEN) {
    console.error(chalk.red.bold('  ✗ Missing TOKEN in .env file!'));
    process.exit(1);
}

// Initialize client
const { RaixClient } = require('./src/client');
const client = new RaixClient();

// Start dashboard when client is ready
client.once('ready', () => {
    const { Dashboard } = require('./src/dashboard/server');
    const dashboard = new Dashboard(client);
    dashboard.start();
});

// Login
client.login(process.env.TOKEN).catch(err => {
    console.error(chalk.red.bold('  ✗ Login failed:'), err.message);
    process.exit(1);
});

// Graceful shutdown
const shutdown = (signal) => {
    console.log(chalk.yellow(`\n  ⚠ Received ${signal}. Shutting down...`));

    // Destroy all players
    for (const [, player] of client.players) {
        try { player.destroy(); } catch { }
    }

    client.destroy();
    process.exit(0);
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => {
    console.error(chalk.red('[Unhandled Rejection]'), err);
});
process.on('uncaughtException', (err) => {
    console.error(chalk.red('[Uncaught Exception]'), err);
});
