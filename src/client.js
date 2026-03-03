/**
 * RaiX Music — Discord Client (Extended) + Lavalink (Shoukaku v4)
 */

const {
    Client,
    GatewayIntentBits,
    Collection,
    REST,
    Routes,
    ActivityType,
    Partials
} = require('discord.js');
const { Shoukaku, Connectors } = require('shoukaku');
const chalk = require('chalk');
const path = require('path');
const fs = require('fs');
const { loadConfig } = require('./utils/config');
const { initDatabase } = require('./utils/database');

class RaixClient extends Client {
    constructor() {
        super({
            intents: [
                GatewayIntentBits.Guilds,
                GatewayIntentBits.GuildMessages,
                GatewayIntentBits.GuildVoiceStates,
                GatewayIntentBits.MessageContent,
                GatewayIntentBits.GuildMembers,
                GatewayIntentBits.GuildPresences,
            ],
            partials: [Partials.Message, Partials.Channel],
            allowedMentions: { parse: ['users'], repliedUser: false },
        });

        /** @type {Collection<string, object>} */
        this.commands = new Collection();
        /** @type {Collection<string, object>} */
        this.aliases = new Collection();
        /** @type {Collection<string, object>} */
        this.slashCommands = new Collection();
        /** @type {Collection<string, import('./player/PlayerManager').GuildPlayer>} */
        this.players = new Collection();
        /** @type {Collection<string, number>} */
        this.cooldowns = new Collection();
        /** @type {Collection<string, NodeJS.Timeout>} */
        this.sleepTimers = new Collection();
        /** @type {Collection<string, Set>} */
        this.voteSkips = new Collection();

        this.config = loadConfig();
        this.ownerIds = (process.env.OWNER_IDS || '').split(',').map(id => id.trim());

        /** @type {Shoukaku} */
        this.shoukaku = null;

        this._init();
    }

    async _init() {
        // Initialize database
        initDatabase();
        console.log(chalk.green('  ✓ Database initialized'));

        // Initialize Lavalink (Shoukaku)
        this._initShoukaku();

        // Load commands
        this._loadCommands();

        // Load events
        this._loadEvents();

        // Register slash commands on ready
        this.once('ready', async () => {
            await this._registerSlashCommands();
            this._startPresenceRotation();
            console.log(chalk.green.bold(`\n  ✓ ${this.user.tag} is online!`));
            console.log(chalk.gray(`    Guilds: ${this.guilds.cache.size} | Users: ${this.guilds.cache.reduce((a, g) => a + g.memberCount, 0)}`));
            console.log(chalk.cyan('══════════════════════════════════════════════════════════\n'));
        });
    }

    _initShoukaku() {
        const lavalinkNodes = [
            {
                name: process.env.LAVALINK_NODE_NAME || 'RaiX Node',
                url: (process.env.LAVALINK_URI || 'http://localhost:2333').replace(/^https?:\/\//, ''),
                auth: process.env.LAVALINK_PASSWORD || 'RaixMusicNode2026',
            },
        ];

        this.shoukaku = new Shoukaku(new Connectors.DiscordJS(this), lavalinkNodes, {
            moveOnDisconnect: false,
            resume: true,
            resumeTimeout: 30,
            reconnectTries: 5,
            reconnectInterval: 5000,
            restTimeout: 25000,
        });

        this.shoukaku.on('ready', (name) => {
            console.log(chalk.green(`  ✓ Lavalink node connected: ${name}`));
        });

        this.shoukaku.on('error', (name, error) => {
            console.error(chalk.red(`  ✗ Lavalink node ${name} error:`), error.message);
        });

        this.shoukaku.on('close', (name, code, reason) => {
            console.warn(chalk.yellow(`  ⚠ Lavalink node ${name} closed: [${code}] ${reason || 'No reason'}`));
        });

        this.shoukaku.on('disconnect', (name, players, moved) => {
            if (moved) return;
            console.warn(chalk.yellow(`  ⚠ Lavalink node ${name} disconnected`));
            // Clean up players from disconnected node
            for (const [guildId] of players) {
                const guildPlayer = this.players.get(guildId);
                if (guildPlayer) guildPlayer.destroy();
            }
        });
    }

    _loadCommands() {
        const commandsPath = path.join(__dirname, 'commands');
        const commandFiles = fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'));

        for (const file of commandFiles) {
            const commands = require(path.join(commandsPath, file));
            for (const cmd of commands) {
                this.commands.set(cmd.name, cmd);
                if (cmd.aliases) {
                    for (const alias of cmd.aliases) {
                        this.aliases.set(alias, cmd);
                    }
                }
                if (cmd.slash) {
                    this.slashCommands.set(cmd.name, cmd);
                }
            }
            console.log(chalk.cyan(`  ✓ Loaded command module: ${file}`));
        }
    }

    _loadEvents() {
        const eventsPath = path.join(__dirname, 'events');
        const eventFiles = fs.readdirSync(eventsPath).filter(f => f.endsWith('.js'));

        for (const file of eventFiles) {
            const event = require(path.join(eventsPath, file));
            if (event.once) {
                this.once(event.name, (...args) => event.execute(this, ...args));
            } else {
                this.on(event.name, (...args) => event.execute(this, ...args));
            }
            console.log(chalk.cyan(`  ✓ Loaded event: ${event.name}`));
        }
    }

    async _registerSlashCommands() {
        const slashData = [];
        for (const [, cmd] of this.slashCommands) {
            if (cmd.slash) {
                slashData.push(cmd.slash.toJSON());
            }
        }

        if (slashData.length === 0) return;

        const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);
        try {
            await rest.put(
                Routes.applicationCommands(this.user.id),
                { body: slashData }
            );
            console.log(chalk.green(`  ✓ Registered ${slashData.length} slash commands`));
        } catch (error) {
            console.error(chalk.red('  ✗ Failed to register slash commands:'), error.message);
        }
    }

    _startPresenceRotation() {
        if (this.config.DISABLE_PRESENCE) return;
        const presences = this.config.PRESENCES || [];
        let index = 0;

        const updatePresence = () => {
            if (presences.length === 0) return;
            let text = presences[index % presences.length];
            text = text.replace('{guild_count}', this.guilds.cache.size.toString());
            this.user.setPresence({
                status: 'online',
                activities: [{
                    name: text,
                    type: ActivityType.Listening,
                }],
            });
            index++;
        };

        updatePresence();
        setInterval(updatePresence, 30000);
    }
}

module.exports = { RaixClient };
