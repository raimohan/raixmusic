require('dotenv').config();

const dns = require('node:dns');

dns.setDefaultResultOrder('ipv4first');

const chalk = require('chalk');
const { MnyelleClient } = require('./src/client');
const { startDashboard } = require('./src/dashboard/server');

if (!process.env.TOKEN) {
    console.error('Missing TOKEN in environment variables.');
    process.exit(1);
}

console.log(chalk.cyan('══════════════════════════════════════════════════════════'));
console.log(chalk.cyan.bold('  Mnyelle Music — Node.js Edition'));
console.log(chalk.gray('  Booting client and dashboard...'));
console.log(chalk.cyan('══════════════════════════════════════════════════════════'));

const client = new MnyelleClient();
const dashboard = startDashboard(client);

client.login(process.env.TOKEN).catch((error) => {
    console.error(chalk.red('  ✗ Discord login failed:'), error.message);
    process.exit(1);
});

function shutdown(signal) {
    console.log(chalk.yellow(`\n  ⚠ Received ${signal}. Shutting down...`));
    try {
        dashboard.server.close();
    } catch {
    }

    client.destroy();
    process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (error) => {
    console.error(chalk.red('  ✗ Unhandled rejection:'), error?.stack || error?.message || error);
    if (error?.cause) {
        console.error(chalk.red('    Cause:'), error.cause?.stack || error.cause?.message || error.cause);
    }
});
process.on('uncaughtException', (error) => {
    console.error(chalk.red('  ✗ Uncaught exception:'), error?.stack || error?.message || error);
    if (error?.cause) {
        console.error(chalk.red('    Cause:'), error.cause?.stack || error.cause?.message || error.cause);
    }
});