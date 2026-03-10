/**
 * Mnyelle Music — Deploy Slash Commands
 * Run: node src/deploy-commands.js
 */

require('dotenv').config();
const { REST, Routes, SlashCommandBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');
const chalk = require('chalk');

async function deploy() {
    const TOKEN = process.env.TOKEN;
    const CLIENT_ID = process.env.CLIENT_ID;

    if (!TOKEN || !CLIENT_ID) {
        console.error(chalk.red('Missing TOKEN or CLIENT_ID in .env'));
        process.exit(1);
    }

    const commands = [];
    const commandsPath = path.join(__dirname, 'commands');
    const commandFiles = fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'));

    for (const file of commandFiles) {
        const cmds = require(path.join(commandsPath, file));
        for (const cmd of cmds) {
            if (cmd.slash) {
                commands.push(cmd.slash.toJSON());
            }
        }
    }

    const rest = new REST({ version: '10' }).setToken(TOKEN);

    try {
        console.log(chalk.yellow(`Deploying ${commands.length} slash commands...`));

        await rest.put(
            Routes.applicationCommands(CLIENT_ID),
            { body: commands }
        );

        console.log(chalk.green.bold(`✓ Successfully deployed ${commands.length} slash commands!`));
    } catch (error) {
        console.error(chalk.red('Failed to deploy:'), error);
    }
}

deploy();
