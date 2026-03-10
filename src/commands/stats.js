/**
 * Mnyelle Music — Stats Commands
 * musicstats, mystats
 */

const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getGuildStats, getUserStats } = require('../utils/database');
const { Colors } = require('../utils/helpers');
const E = require('../utils/emojis');

// ═══════════ MUSIC STATS COMMAND ═══════════
const musicstatsCommand = {
    name: 'musicstats',
    aliases: ['mstats'],
    description: 'View server music statistics.',
    usage: 'musicstats',
    category: 'Stats',
    cooldown: 10,
    slash: new SlashCommandBuilder().setName('musicstats').setDescription('View server music statistics'),

    async execute({ client, message }) {
        const embed = buildGuildStatsEmbed(message.guild);
        message.reply({ embeds: [embed] });
    },

    async slashExecute({ client, interaction }) {
        const embed = buildGuildStatsEmbed(interaction.guild);
        interaction.reply({ embeds: [embed] });
    },
};

function buildGuildStatsEmbed(guild) {
    const stats = getGuildStats(guild.id);

    const embed = new EmbedBuilder()
        .setTitle(`${E.STATS} Server Music Stats`)
        .setDescription(`**Total Tracks Played:** \`${stats.total}\``)
        .setColor(Colors.PRIMARY)
        .setFooter({ text: 'Mnyelle Music' });

    if (stats.topSongs.length > 0) {
        const songsText = stats.topSongs.map((s, i) =>
            `**${i + 1}.** ${s.track_title} — ${s.track_author || 'Unknown'} (${s.count} plays)`
        ).join('\n');
        embed.addFields({ name: `${E.MUSIC_NOTE} Top Songs`, value: songsText, inline: false });
    }

    if (stats.topUsers.length > 0) {
        const usersText = stats.topUsers.map((u, i) =>
            `**${i + 1}.** <@${u.user_id}> — ${u.count} tracks`
        ).join('\n');
        embed.addFields({ name: `${E.CROWN} Top Listeners`, value: usersText, inline: false });
    }

    return embed;
}

// ═══════════ MY STATS COMMAND ═══════════
const mystatsCommand = {
    name: 'mystats',
    aliases: [],
    description: 'View your personal music stats.',
    usage: 'mystats',
    category: 'Stats',
    cooldown: 10,
    slash: new SlashCommandBuilder().setName('mystats').setDescription('View your personal music stats'),

    async execute({ client, message }) {
        const embed = buildUserStatsEmbed(message.guild, message.author);
        message.reply({ embeds: [embed] });
    },

    async slashExecute({ client, interaction }) {
        const embed = buildUserStatsEmbed(interaction.guild, interaction.user);
        interaction.reply({ embeds: [embed] });
    },
};

function buildUserStatsEmbed(guild, user) {
    const stats = getUserStats(guild.id, user.id);

    const embed = new EmbedBuilder()
        .setTitle(`${E.STATS} ${user.displayName}'s Music Stats`)
        .setDescription(`**Total Tracks Played:** \`${stats.total}\``)
        .setColor(Colors.PRIMARY)
        .setFooter({ text: 'Mnyelle Music' });

    if (stats.topSongs.length > 0) {
        const songsText = stats.topSongs.map((s, i) =>
            `**${i + 1}.** ${s.track_title} — ${s.track_author || 'Unknown'} (${s.count} plays)`
        ).join('\n');
        embed.addFields({ name: `${E.MUSIC_NOTE} Your Top Songs`, value: songsText, inline: false });
    }

    return embed;
}

module.exports = [
    musicstatsCommand,
    mystatsCommand,
];
