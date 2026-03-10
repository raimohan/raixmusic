/**
 * Mnyelle Music — Admin Commands
 * settings, prefix, djrole, requestchannel, blacklistsong, toggleexplicit,
 * maxqueue, defaultvolume, voteskipthreshold, toggleannounce, autodisconnect
 */

const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const {
    getGuildConfig, updateGuildConfig, getServerSettings, updateServerSetting,
    getBlacklistedSongs, addBlacklistKeyword, removeBlacklistKeyword, clearBlacklist,
} = require('../utils/database');
const { successEmbed, errorEmbed, Colors } = require('../utils/helpers');

// ═══════════ SETTINGS COMMAND ═══════════
const settingsCommand = {
    name: 'settings',
    aliases: ['config'],
    description: 'View current server music settings.',
    usage: 'settings',
    category: 'Admin',
    cooldown: 5,
    permissions: [PermissionFlagsBits.Administrator],
    slash: new SlashCommandBuilder().setName('settings').setDescription('View server music settings').setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute({ client, message }) {
        const embed = buildSettingsEmbed(message.guild);
        message.reply({ embeds: [embed] });
    },

    async slashExecute({ client, interaction }) {
        const embed = buildSettingsEmbed(interaction.guild);
        interaction.reply({ embeds: [embed] });
    },
};

function buildSettingsEmbed(guild) {
    const cfg = getGuildConfig(guild.id);
    const s = getServerSettings(guild.id);

    const djRole = s.dj_role_id ? guild.roles.cache.get(s.dj_role_id) : null;
    const reqCh = s.request_channel_id ? `<#${s.request_channel_id}>` : '`None`';

    return new EmbedBuilder()
        .setTitle('⚙️ Server Settings')
        .addFields(
            { name: 'Prefix', value: `\`${cfg.prefix}\``, inline: true },
            { name: 'Default Volume', value: `\`${s.default_volume}%\``, inline: true },
            { name: 'DJ Role', value: djRole ? djRole.toString() : '`None`', inline: true },
            { name: 'Request Channel', value: reqCh, inline: true },
            { name: 'Max Queue/User', value: `\`${s.max_queue_per_user}\``, inline: true },
            { name: 'Explicit Content', value: s.allow_explicit ? '✅' : '❌', inline: true },
            { name: 'Announce Songs', value: s.announce_songs ? '✅' : '❌', inline: true },
            { name: 'Vote Skip %', value: `\`${Math.round(s.vote_skip_threshold * 100)}%\``, inline: true },
            { name: '24/7 Mode', value: s.twentyfour_seven ? '✅' : '❌', inline: true },
            { name: 'Auto Disconnect', value: s.auto_disconnect ? '✅' : '❌', inline: true },
        )
        .setColor(Colors.DARK)
        .setFooter({ text: 'Use individual commands to change settings | Mnyelle Music' });
}

// ═══════════ PREFIX COMMAND ═══════════
const prefixCommand = {
    name: 'prefix',
    aliases: [],
    description: 'Change the bot prefix for this server.',
    usage: 'prefix <new_prefix>',
    category: 'Admin',
    cooldown: 5,
    permissions: [PermissionFlagsBits.Administrator],
    slash: new SlashCommandBuilder()
        .setName('prefix')
        .setDescription('Change the bot prefix')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addStringOption(opt => opt.setName('prefix').setDescription('New prefix (max 5 chars)').setRequired(true)),

    async execute({ client, message, args }) {
        const newPrefix = args[0];
        if (!newPrefix) return message.reply({ embeds: [errorEmbed('Please provide a new prefix.')] });
        if (newPrefix.length > 5) return message.reply({ embeds: [errorEmbed('Prefix must be 5 characters or less.')] });

        updateGuildConfig(message.guild.id, { prefix: newPrefix });
        message.reply({ embeds: [successEmbed(`✅ Prefix changed to \`${newPrefix}\`.`)] });
    },

    async slashExecute({ client, interaction }) {
        const newPrefix = interaction.options.getString('prefix');
        if (newPrefix.length > 5) return interaction.reply({ embeds: [errorEmbed('Prefix must be 5 characters or less.')], ephemeral: true });

        updateGuildConfig(interaction.guild.id, { prefix: newPrefix });
        interaction.reply({ embeds: [successEmbed(`✅ Prefix changed to \`${newPrefix}\`.`)] });
    },
};

// ═══════════ DJ ROLE COMMAND ═══════════
const djroleCommand = {
    name: 'djrole',
    aliases: ['dj'],
    description: 'Set/remove the DJ role for music commands.',
    usage: 'djrole set @role | djrole remove',
    category: 'Admin',
    cooldown: 5,
    permissions: [PermissionFlagsBits.Administrator],
    slash: new SlashCommandBuilder()
        .setName('djrole')
        .setDescription('Manage DJ role')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(sub => sub.setName('set').setDescription('Set the DJ role')
            .addRoleOption(opt => opt.setName('role').setDescription('DJ role').setRequired(true)))
        .addSubcommand(sub => sub.setName('remove').setDescription('Remove DJ role restriction'))
        .addSubcommand(sub => sub.setName('view').setDescription('View current DJ role')),

    async execute({ client, message, args }) {
        const sub = args[0]?.toLowerCase();

        if (sub === 'set') {
            const role = message.mentions.roles.first() || message.guild.roles.cache.get(args[1]);
            if (!role) return message.reply({ embeds: [errorEmbed('Please mention a role or provide a role ID.')] });

            updateServerSetting(message.guild.id, 'dj_role_id', role.id);
            message.reply({ embeds: [successEmbed(`✅ DJ role set to ${role}.`)] });
        } else if (sub === 'remove' || sub === 'clear') {
            updateServerSetting(message.guild.id, 'dj_role_id', null);
            message.reply({ embeds: [successEmbed('✅ DJ role removed. Everyone can use music commands.')] });
        } else {
            const settings = getServerSettings(message.guild.id);
            const role = settings.dj_role_id ? message.guild.roles.cache.get(settings.dj_role_id) : null;
            const desc = role ? `Current DJ role: ${role}` : 'No DJ role set. Everyone can use music commands.';

            const embed = new EmbedBuilder()
                .setTitle('🎧 DJ Role System')
                .setDescription(desc)
                .addFields(
                    { name: 'Set DJ Role', value: '`>djrole set @role`', inline: true },
                    { name: 'Remove DJ Role', value: '`>djrole remove`', inline: true },
                )
                .setColor(Colors.DARK)
                .setFooter({ text: 'Mnyelle Music' });
            message.reply({ embeds: [embed] });
        }
    },

    async slashExecute({ client, interaction }) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'set') {
            const role = interaction.options.getRole('role');
            updateServerSetting(interaction.guild.id, 'dj_role_id', role.id);
            interaction.reply({ embeds: [successEmbed(`✅ DJ role set to ${role}.`)] });
        } else if (sub === 'remove') {
            updateServerSetting(interaction.guild.id, 'dj_role_id', null);
            interaction.reply({ embeds: [successEmbed('✅ DJ role removed.')] });
        } else {
            const settings = getServerSettings(interaction.guild.id);
            const role = settings.dj_role_id ? interaction.guild.roles.cache.get(settings.dj_role_id) : null;
            interaction.reply({ content: role ? `Current DJ role: ${role}` : 'No DJ role set.' });
        }
    },
};

// ═══════════ REQUEST CHANNEL COMMAND ═══════════
const requestchannelCommand = {
    name: 'requestchannel',
    aliases: ['reqch'],
    description: 'Set/remove the request channel for music commands.',
    usage: 'requestchannel set #channel | requestchannel remove',
    category: 'Admin',
    cooldown: 5,
    permissions: [PermissionFlagsBits.Administrator],
    slash: new SlashCommandBuilder()
        .setName('requestchannel')
        .setDescription('Manage request channel')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(sub => sub.setName('set').setDescription('Set request channel')
            .addChannelOption(opt => opt.setName('channel').setDescription('Channel').setRequired(true)))
        .addSubcommand(sub => sub.setName('remove').setDescription('Remove request channel'))
        .addSubcommand(sub => sub.setName('view').setDescription('View current request channel')),

    async execute({ client, message, args }) {
        const sub = args[0]?.toLowerCase();

        if (sub === 'set') {
            const channel = message.mentions.channels.first() || message.guild.channels.cache.get(args[1]);
            if (!channel) return message.reply({ embeds: [errorEmbed('Please mention a channel.')] });

            updateServerSetting(message.guild.id, 'request_channel_id', channel.id);
            message.reply({ embeds: [successEmbed(`✅ Request channel set to ${channel}.`)] });
        } else if (sub === 'remove' || sub === 'clear') {
            updateServerSetting(message.guild.id, 'request_channel_id', null);
            message.reply({ embeds: [successEmbed('✅ Request channel removed.')] });
        } else {
            const settings = getServerSettings(message.guild.id);
            const desc = settings.request_channel_id ? `Current: <#${settings.request_channel_id}>` : 'No request channel set.';

            const embed = new EmbedBuilder()
                .setTitle('📻 Request Channel')
                .setDescription(desc)
                .addFields(
                    { name: 'Set Channel', value: '`>requestchannel set #channel`', inline: true },
                    { name: 'Remove', value: '`>requestchannel remove`', inline: true },
                )
                .setColor(Colors.DARK)
                .setFooter({ text: 'Mnyelle Music' });
            message.reply({ embeds: [embed] });
        }
    },

    async slashExecute({ client, interaction }) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'set') {
            const channel = interaction.options.getChannel('channel');
            updateServerSetting(interaction.guild.id, 'request_channel_id', channel.id);
            interaction.reply({ embeds: [successEmbed(`✅ Request channel set to ${channel}.`)] });
        } else if (sub === 'remove') {
            updateServerSetting(interaction.guild.id, 'request_channel_id', null);
            interaction.reply({ embeds: [successEmbed('✅ Request channel removed.')] });
        } else {
            const settings = getServerSettings(interaction.guild.id);
            interaction.reply({ content: settings.request_channel_id ? `Current: <#${settings.request_channel_id}>` : 'No request channel set.' });
        }
    },
};

// ═══════════ BLACKLIST SONG COMMAND ═══════════
const blacklistsongCommand = {
    name: 'blacklistsong',
    aliases: ['blsong'],
    description: 'Manage blacklisted songs/keywords.',
    usage: 'blacklistsong add <keyword> | blacklistsong remove <keyword> | blacklistsong clear',
    category: 'Admin',
    cooldown: 5,
    permissions: [PermissionFlagsBits.Administrator],

    async execute({ client, message, args }) {
        const sub = args[0]?.toLowerCase();

        if (sub === 'add') {
            const keyword = args.slice(1).join(' ');
            if (!keyword) return message.reply({ embeds: [errorEmbed('Provide a keyword.')] });
            addBlacklistKeyword(message.guild.id, keyword);
            message.reply({ embeds: [successEmbed(`✅ Added \`${keyword}\` to song blacklist.`)] });
        } else if (sub === 'remove') {
            const keyword = args.slice(1).join(' ');
            if (!keyword) return message.reply({ embeds: [errorEmbed('Provide a keyword.')] });
            removeBlacklistKeyword(message.guild.id, keyword);
            message.reply({ embeds: [successEmbed(`✅ Removed \`${keyword}\` from song blacklist.`)] });
        } else if (sub === 'clear') {
            clearBlacklist(message.guild.id);
            message.reply({ embeds: [successEmbed('✅ Song blacklist cleared.')] });
        } else {
            const keywords = getBlacklistedSongs(message.guild.id);
            const desc = keywords.length > 0
                ? `Blacklisted keywords:\n${keywords.map(k => `\`${k}\``).join(', ')}`
                : 'No blacklisted keywords.';

            const embed = new EmbedBuilder()
                .setTitle('🚫 Song Blacklist')
                .setDescription(desc)
                .addFields(
                    { name: 'Add', value: '`>blacklistsong add <keyword>`', inline: true },
                    { name: 'Remove', value: '`>blacklistsong remove <keyword>`', inline: true },
                )
                .setColor(Colors.DARK)
                .setFooter({ text: 'Songs with blacklisted keywords will be blocked | Mnyelle Music' });
            message.reply({ embeds: [embed] });
        }
    },
};

// ═══════════ TOGGLE EXPLICIT COMMAND ═══════════
const toggleexplicitCommand = {
    name: 'toggleexplicit',
    aliases: ['explicit'],
    description: 'Toggle explicit content filter.',
    usage: 'toggleexplicit',
    category: 'Admin',
    cooldown: 5,
    permissions: [PermissionFlagsBits.Administrator],

    async execute({ client, message }) {
        const settings = getServerSettings(message.guild.id);
        const newVal = settings.allow_explicit ? 0 : 1;
        updateServerSetting(message.guild.id, 'allow_explicit', newVal);
        const status = newVal ? 'allowed' : 'blocked';
        message.reply({ embeds: [successEmbed(`✅ Explicit content is now **${status}**.`)] });
    },
};

// ═══════════ MAX QUEUE COMMAND ═══════════
const maxqueueCommand = {
    name: 'maxqueue',
    aliases: ['mqpp'],
    description: 'Set max queue songs per user.',
    usage: 'maxqueue <limit>',
    category: 'Admin',
    cooldown: 5,
    permissions: [PermissionFlagsBits.Administrator],

    async execute({ client, message, args }) {
        const limit = parseInt(args[0]);
        if (isNaN(limit) || limit < 1 || limit > 500) {
            return message.reply({ embeds: [errorEmbed('Limit must be between 1 and 500.')] });
        }
        updateServerSetting(message.guild.id, 'max_queue_per_user', limit);
        message.reply({ embeds: [successEmbed(`✅ Max queue per user set to **${limit}**.`)] });
    },
};

// ═══════════ DEFAULT VOLUME COMMAND ═══════════
const defaultvolumeCommand = {
    name: 'defaultvolume',
    aliases: ['defvol'],
    description: 'Set the default volume for the server.',
    usage: 'defaultvolume <1-100>',
    category: 'Admin',
    cooldown: 5,
    permissions: [PermissionFlagsBits.Administrator],

    async execute({ client, message, args }) {
        const vol = parseInt(args[0]);
        if (isNaN(vol) || vol < 1 || vol > 100) {
            return message.reply({ embeds: [errorEmbed('Volume must be between 1 and 100.')] });
        }
        updateServerSetting(message.guild.id, 'default_volume', vol);
        message.reply({ embeds: [successEmbed(`✅ Default volume set to **${vol}%**.`)] });
    },
};

// ═══════════ VOTE SKIP THRESHOLD COMMAND ═══════════
const voteskipthresholdCommand = {
    name: 'voteskipthreshold',
    aliases: ['vst'],
    description: 'Set vote skip threshold (1-100%).',
    usage: 'voteskipthreshold <percentage>',
    category: 'Admin',
    cooldown: 5,
    permissions: [PermissionFlagsBits.Administrator],

    async execute({ client, message, args }) {
        const pct = parseInt(args[0]);
        if (isNaN(pct) || pct < 1 || pct > 100) {
            return message.reply({ embeds: [errorEmbed('Percentage must be between 1 and 100.')] });
        }
        updateServerSetting(message.guild.id, 'vote_skip_threshold', pct / 100);
        message.reply({ embeds: [successEmbed(`✅ Vote skip threshold set to **${pct}%**.`)] });
    },
};

// ═══════════ TOGGLE ANNOUNCE COMMAND ═══════════
const toggleannounceCommand = {
    name: 'toggleannounce',
    aliases: [],
    description: 'Toggle song announcements on/off.',
    usage: 'toggleannounce',
    category: 'Admin',
    cooldown: 5,
    permissions: [PermissionFlagsBits.Administrator],

    async execute({ client, message }) {
        const settings = getServerSettings(message.guild.id);
        const newVal = settings.announce_songs ? 0 : 1;
        updateServerSetting(message.guild.id, 'announce_songs', newVal);
        const status = newVal ? 'enabled' : 'disabled';
        message.reply({ embeds: [successEmbed(`✅ Song announcements **${status}**.`)] });
    },
};

// ═══════════ AUTO DISCONNECT COMMAND ═══════════
const autodisconnectCommand = {
    name: 'autodisconnect',
    aliases: ['autodc'],
    description: 'Toggle auto-disconnect on idle.',
    usage: 'autodisconnect',
    category: 'Admin',
    cooldown: 5,
    permissions: [PermissionFlagsBits.Administrator],

    async execute({ client, message }) {
        const settings = getServerSettings(message.guild.id);
        const newVal = settings.auto_disconnect ? 0 : 1;
        updateServerSetting(message.guild.id, 'auto_disconnect', newVal);
        const status = newVal ? 'enabled' : 'disabled';
        message.reply({ embeds: [successEmbed(`✅ Auto-disconnect **${status}**.`)] });
    },
};

module.exports = [
    settingsCommand,
    prefixCommand,
    djroleCommand,
    requestchannelCommand,
    blacklistsongCommand,
    toggleexplicitCommand,
    maxqueueCommand,
    defaultvolumeCommand,
    voteskipthresholdCommand,
    toggleannounceCommand,
    autodisconnectCommand,
];
