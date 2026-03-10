/**
 * Mnyelle Music — Playlist Commands (Lavalink)
 * save, load, list, view, delete, import
 */

const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { Track, GuildPlayer, getPlayer, createPlayer } = require('../player/PlayerManager');
const { savePlaylist, getPlaylist, getUserPlaylists, deletePlaylist } = require('../utils/database');
const { successEmbed, errorEmbed, Colors, formatDuration, truncate } = require('../utils/helpers');
const E = require('../utils/emojis');

// ═══════════ PLAYLIST SAVE ═══════════
const playlistSaveCommand = {
    name: 'plsave',
    aliases: ['playlistsave', 'pls'],
    description: 'Save the current queue as a playlist.',
    usage: 'plsave <name>',
    category: 'Playlist',
    cooldown: 5,
    slash: new SlashCommandBuilder()
        .setName('plsave')
        .setDescription('Save the current queue as a playlist')
        .addStringOption(opt => opt.setName('name').setDescription('Playlist name').setRequired(true)),

    async execute({ client, message, args }) {
        const name = args.join(' ');
        if (!name) return message.reply({ embeds: [errorEmbed('Provide a playlist name.')] });

        const player = getPlayer(client, message.guild);
        if (!player?.current) return message.reply({ embeds: [errorEmbed('Nothing playing. Queue some tracks first.')] });

        const tracks = [player.current, ...player.queue].map(t => ({
            title: t.title, author: t.author, url: t.url,
            duration: t.duration, encoded: t.encoded,
            searchQuery: t.searchQuery || `${t.title} ${t.author}`,
        }));

        savePlaylist(message.guild.id, message.author.id, name, tracks);
        message.reply({ embeds: [successEmbed(`${E.FOLDER} Saved playlist **${name}** with **${tracks.length}** tracks.`)] });
    },

    async slashExecute({ client, interaction }) {
        const name = interaction.options.getString('name');
        const player = getPlayer(client, interaction.guild);
        if (!player?.current) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });

        const tracks = [player.current, ...player.queue].map(t => ({
            title: t.title, author: t.author, url: t.url,
            duration: t.duration, encoded: t.encoded,
            searchQuery: t.searchQuery || `${t.title} ${t.author}`,
        }));

        savePlaylist(interaction.guild.id, interaction.user.id, name, tracks);
        interaction.reply({ embeds: [successEmbed(`${E.FOLDER} Saved playlist **${name}** with **${tracks.length}** tracks.`)] });
    },
};

// ═══════════ PLAYLIST LOAD ═══════════
const playlistLoadCommand = {
    name: 'plload',
    aliases: ['playlistload', 'pll'],
    description: 'Load a saved playlist.',
    usage: 'plload <name>',
    category: 'Playlist',
    cooldown: 5,
    slash: new SlashCommandBuilder()
        .setName('plload')
        .setDescription('Load a saved playlist')
        .addStringOption(opt => opt.setName('name').setDescription('Playlist name').setRequired(true)),

    async execute({ client, message, args }) {
        const name = args.join(' ');
        if (!name) return message.reply({ embeds: [errorEmbed('Provide a playlist name.')] });
        await handlePlaylistLoad(client, message, name);
    },

    async slashExecute({ client, interaction }) {
        await interaction.deferReply();
        await handlePlaylistLoad(client, interaction, interaction.options.getString('name'), true);
    },
};

async function handlePlaylistLoad(client, ctx, name, isSlash = false) {
    const reply = isSlash ? (c) => ctx.editReply(c) : (c) => ctx.reply(c);
    const userId = (ctx.author || ctx.user).id;
    const member = ctx.member;

    const playlist = getPlaylist(ctx.guild.id, userId, name);
    if (!playlist) return reply({ embeds: [errorEmbed(`Playlist **${name}** not found.`)] });

    let tracks;
    try { tracks = JSON.parse(playlist.tracks); } catch { return reply({ embeds: [errorEmbed('Failed to parse playlist.')] }); }
    if (!tracks.length) return reply({ embeds: [errorEmbed('Playlist is empty.')] });
    if (!member.voice?.channel) return reply({ embeds: [errorEmbed('Join a voice channel.')] });

    let player = getPlayer(client, ctx.guild);
    if (!player) player = await createPlayer(client, ctx.guild, member.voice.channel, ctx.channel);

    const trackObjects = tracks.map(t => new Track({
        title: t.title, author: t.author, url: t.url, duration: t.duration,
        encoded: t.encoded || '',
        searchQuery: t.searchQuery || `${t.title} ${t.author}`,
        requester: member,
    }));

    player.enqueue(trackObjects);
    if (!player.playing) await player.play();

    return reply({ embeds: [successEmbed(`${E.FOLDER} Loaded playlist **${name}** with **${trackObjects.length}** tracks.`)] });
}

// ═══════════ PLAYLIST LIST ═══════════
const playlistListCommand = {
    name: 'pllist',
    aliases: ['playlists', 'myplaylists'],
    description: 'View your saved playlists.',
    usage: 'pllist',
    category: 'Playlist',
    cooldown: 5,
    slash: new SlashCommandBuilder().setName('pllist').setDescription('View your saved playlists'),

    async execute({ client, message }) {
        const pls = getUserPlaylists(message.guild.id, message.author.id);
        if (!pls.length) return message.reply({ embeds: [errorEmbed('No saved playlists.')] });
        message.reply({
            embeds: [new EmbedBuilder()
                .setTitle(`${E.FOLDER} Your Playlists`)
                .setDescription(pls.map((p, i) => `**${i + 1}.** \`${p.name}\` — ${p.track_count} tracks`).join('\n'))
                .setColor(Colors.PRIMARY).setFooter({ text: 'Use >plload <name> to load | Mnyelle Music' })]
        });
    },

    async slashExecute({ client, interaction }) {
        const pls = getUserPlaylists(interaction.guild.id, interaction.user.id);
        if (!pls.length) return interaction.reply({ embeds: [errorEmbed('No saved playlists.')], ephemeral: true });
        interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle(`${E.FOLDER} Your Playlists`)
                .setDescription(pls.map((p, i) => `**${i + 1}.** \`${p.name}\` — ${p.track_count} tracks`).join('\n'))
                .setColor(Colors.PRIMARY)]
        });
    },
};

// ═══════════ PLAYLIST VIEW ═══════════
const playlistViewCommand = {
    name: 'plview',
    aliases: ['playlistview'],
    description: 'View tracks in a playlist.',
    usage: 'plview <name>',
    category: 'Playlist',
    cooldown: 5,
    slash: new SlashCommandBuilder()
        .setName('plview')
        .setDescription('View tracks in a playlist')
        .addStringOption(opt => opt.setName('name').setDescription('Playlist name').setRequired(true)),

    async execute({ client, message, args }) {
        const name = args.join(' ');
        if (!name) return message.reply({ embeds: [errorEmbed('Provide a name.')] });
        const pl = getPlaylist(message.guild.id, message.author.id, name);
        if (!pl) return message.reply({ embeds: [errorEmbed(`Playlist **${name}** not found.`)] });
        message.reply({ embeds: [buildPlaylistEmbed(name, JSON.parse(pl.tracks))] });
    },

    async slashExecute({ client, interaction }) {
        const name = interaction.options.getString('name');
        const pl = getPlaylist(interaction.guild.id, interaction.user.id, name);
        if (!pl) return interaction.reply({ embeds: [errorEmbed(`Not found.`)], ephemeral: true });
        interaction.reply({ embeds: [buildPlaylistEmbed(name, JSON.parse(pl.tracks))] });
    },
};

function buildPlaylistEmbed(name, tracks) {
    let desc = tracks.slice(0, 15).map((t, i) =>
        `\`${i + 1}.\` **${truncate(t.title, 40)}** — ${t.author || 'Unknown'} (\`${formatDuration(t.duration)}\`)`
    ).join('\n');
    if (tracks.length > 15) desc += `\n\n*...and ${tracks.length - 15} more*`;
    return new EmbedBuilder()
        .setTitle(`${E.FOLDER} Playlist: ${name}`)
        .setDescription(desc)
        .addFields({ name: 'Total', value: `${tracks.length}`, inline: true })
        .setColor(Colors.PRIMARY).setFooter({ text: 'Mnyelle Music' });
}

// ═══════════ PLAYLIST DELETE ═══════════
const playlistDeleteCommand = {
    name: 'pldelete',
    aliases: ['playlistdelete', 'pld'],
    description: 'Delete a playlist.',
    usage: 'pldelete <name>',
    category: 'Playlist',
    cooldown: 5,
    slash: new SlashCommandBuilder()
        .setName('pldelete').setDescription('Delete a saved playlist')
        .addStringOption(opt => opt.setName('name').setDescription('Playlist name').setRequired(true)),

    async execute({ client, message, args }) {
        const name = args.join(' ');
        if (!name) return message.reply({ embeds: [errorEmbed('Provide a name.')] });
        const res = deletePlaylist(message.guild.id, message.author.id, name);
        if (res.changes === 0) return message.reply({ embeds: [errorEmbed(`Not found.`)] });
        message.reply({ embeds: [successEmbed(`${E.DELETE} Deleted playlist **${name}**.`)] });
    },

    async slashExecute({ client, interaction }) {
        const name = interaction.options.getString('name');
        const res = deletePlaylist(interaction.guild.id, interaction.user.id, name);
        if (res.changes === 0) return interaction.reply({ embeds: [errorEmbed(`Not found.`)], ephemeral: true });
        interaction.reply({ embeds: [successEmbed(`${E.DELETE} Deleted **${name}**.`)] });
    },
};

// ═══════════ PLAYLIST IMPORT ═══════════
const playlistImportCommand = {
    name: 'plimport',
    aliases: ['playlistimport'],
    description: 'Import a playlist from a YouTube/Spotify URL.',
    usage: 'plimport <name> <url>',
    category: 'Playlist',
    cooldown: 10,
    slash: new SlashCommandBuilder()
        .setName('plimport').setDescription('Import playlist from URL')
        .addStringOption(opt => opt.setName('name').setDescription('Playlist name').setRequired(true))
        .addStringOption(opt => opt.setName('url').setDescription('YouTube/Spotify playlist URL').setRequired(true)),

    async execute({ client, message, args }) {
        if (args.length < 2) return message.reply({ embeds: [errorEmbed('Usage: `>plimport <name> <url>`')] });
        const name = args[0];
        const url = args.slice(1).join(' ');
        const loading = await message.reply({ embeds: [{ description: `${E.FOLDER} Importing...`, color: Colors.DARK }] });

        try {
            const resolved = await GuildPlayer.resolve(client, url);
            if (!resolved.tracks.length) return loading.edit({ embeds: [errorEmbed('No tracks found.')] });

            const trackData = resolved.tracks.map(t => ({
                title: t.title, author: t.author, url: t.url,
                duration: t.duration, encoded: t.encoded,
                searchQuery: `${t.title} ${t.author}`,
            }));

            savePlaylist(message.guild.id, message.author.id, name, trackData);
            loading.edit({ embeds: [successEmbed(`${E.FOLDER} Imported **${trackData.length}** tracks as **${name}**.`)] });
        } catch (err) {
            loading.edit({ embeds: [errorEmbed(`Import failed: ${err.message}`)] });
        }
    },

    async slashExecute({ client, interaction }) {
        const name = interaction.options.getString('name');
        const url = interaction.options.getString('url');
        await interaction.deferReply();

        try {
            const resolved = await GuildPlayer.resolve(client, url);
            if (!resolved.tracks.length) return interaction.editReply({ embeds: [errorEmbed('No tracks found.')] });

            const trackData = resolved.tracks.map(t => ({
                title: t.title, author: t.author, url: t.url,
                duration: t.duration, encoded: t.encoded,
                searchQuery: `${t.title} ${t.author}`,
            }));

            savePlaylist(interaction.guild.id, interaction.user.id, name, trackData);
            interaction.editReply({ embeds: [successEmbed(`${E.FOLDER} Imported **${trackData.length}** tracks as **${name}**.`)] });
        } catch (err) {
            interaction.editReply({ embeds: [errorEmbed(`Failed: ${err.message}`)] });
        }
    },
};

module.exports = [
    playlistSaveCommand, playlistLoadCommand, playlistListCommand,
    playlistViewCommand, playlistDeleteCommand, playlistImportCommand,
];
