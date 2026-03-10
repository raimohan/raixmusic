/**
 * Mnyelle Music — Core Music Commands (Lavalink via Shoukaku)
 * play, pause, resume, skip, stop, queue, nowplaying, volume,
 * loop, shuffle, seek, join, disconnect, autoplay, replay,
 * search, voteskip, sleeptimer, 247, clearqueue, remove
 */

const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { Track, GuildPlayer, getPlayer, createPlayer } = require('../player/PlayerManager');
const { createPlayerButtons, createVoteSkipButton, createSleepTimerButtons, createSearchButtons } = require('../player/buttons');
const { spotify } = require('../utils/spotify');
const { getServerSettings, recordTrackPlay, getBlacklistedSongs } = require('../utils/database');
const {
    successEmbed, errorEmbed, infoEmbed, Colors,
    formatDuration, truncate,
    hasDJPermission, isRequestChannel,
} = require('../utils/helpers');
const E = require('../utils/emojis');

// ═══════════ Helper: Ensure voice ═══════════
async function ensureVoice(client, message, { needsPlayer = false, needsPlaying = false } = {}) {
    const member = message.member;
    if (!member.voice?.channel) {
        await message.reply({ embeds: [errorEmbed('You need to be in a voice channel.')] });
        return null;
    }

    const settings = getServerSettings(message.guild.id);

    if (!isRequestChannel(message.channel, settings)) {
        await message.reply({ embeds: [errorEmbed(`Music commands only work in <#${settings.request_channel_id}>.`)] });
        return null;
    }

    if (!hasDJPermission(member, settings)) {
        await message.reply({ embeds: [errorEmbed('You need the DJ role to use this command.')] });
        return null;
    }

    let player = getPlayer(client, message.guild);

    if (needsPlayer && !player) {
        await message.reply({ embeds: [errorEmbed('Nothing is playing right now.')] });
        return null;
    }

    if (needsPlaying && (!player || !player.current)) {
        await message.reply({ embeds: [errorEmbed('Nothing is playing right now.')] });
        return null;
    }

    return { player, voiceChannel: member.voice.channel, settings };
}

// ═══════════ Now Playing Embed ═══════════

/**
 * Create a smooth Unicode progress line:   ━━━━━●━━━━━━━━━
 */
function createProgressLine(current, total, length = 17) {
    if (!total || total <= 0) return '━'.repeat(length);
    const progress = Math.max(0, Math.min(1, current / total));
    const filled = Math.round(progress * length);
    const left = '━'.repeat(Math.max(0, filled - 1));
    const dot = '●';
    const right = '━'.repeat(Math.max(0, length - filled));
    return left + dot + right;
}

function createNowPlayingEmbed(player, track) {
    const progress = createProgressLine(player.position, track.duration);
    const position = formatDuration(player.position);
    const duration = formatDuration(track.duration);
    const pct = track.duration > 0
        ? Math.round((player.position / track.duration) * 100)
        : 0;

    let loopText;
    if (player.loop === 'track') loopText = `${E.LOOP_TRACK} Track`;
    else if (player.loop === 'queue') loopText = `${E.LOOP_QUEUE} Queue`;
    else loopText = 'Off';

    const autoplayText = player.autoplay ? `${E.SUCCESS} On` : `${E.ERROR} Off`;

    // Determine embed color by source URL
    let color = Colors.PRIMARY;
    if (track.url?.includes('spotify')) color = 0x1DB954;
    else if (track.url?.includes('soundcloud')) color = 0xFF5500;
    else if (track.url?.includes('youtu')) color = 0xFF0000;

    const detailLine = [
        `${E.ARTIST} ${truncate(track.author, 28)}`,
        `${E.VOLUME} ${player.volume}%`,
        `${E.QUEUE} ${player.queue.length}`,
    ].join('  •  ');

    const modeLine = [
        `Loop ${loopText}`,
        `Autoplay ${player.autoplay ? 'On' : 'Off'}`,
    ].join('  •  ');

    const embed = new EmbedBuilder()
        .setTitle(truncate(track.title, 60))
        .setURL(track.url || null)
        .setDescription([
            `### ${detailLine}`,
            '',
            `\`${position}\`  ${progress}  \`${duration}\``,
            `${pct}% complete`,
            '',
            modeLine,
        ].join('\n'))
        .addFields(
            { name: 'Duration', value: `\`${duration}\``, inline: true },
            { name: 'Requested By', value: `\`${truncate(track.requester?.displayName || 'Unknown', 24)}\``, inline: true },
            { name: 'Next Up', value: player.queue[0] ? `[${truncate(player.queue[0].title, 26)}](${player.queue[0].url})` : '`Queue empty`', inline: false },
        )
        .setColor(color)
        .setFooter({
            text: 'Mnyelle Music',
        })
        .setTimestamp();

    if (track.thumbnail) embed.setThumbnail(track.thumbnail);

    return { embed };
}

/**
 * Helper: reply/send Now Playing embed
 */
async function replyNowPlaying(replyFn, player, track, extraComponents) {
    const { embed } = createNowPlayingEmbed(player, track);
    const { createPlayerButtons } = require('../player/buttons');
    const components = extraComponents || createPlayerButtons(player);
    return replyFn({ embeds: [embed], components });
}

// ═══════════ PLAY ═══════════
const playCommand = {
    name: 'play',
    aliases: ['p'],
    description: 'Play a song from YouTube, Spotify, SoundCloud, or URL.',
    usage: 'play <query/url>',
    category: 'Music',
    cooldown: 3,
    slash: new SlashCommandBuilder()
        .setName('play')
        .setDescription('Play a song from YouTube, Spotify, or URL')
        .addStringOption(opt => opt.setName('query').setDescription('Song name or URL').setRequired(true)),

    async execute({ client, message, args }) {
        const query = args.join(' ');
        if (!query) return message.reply({ embeds: [errorEmbed('Provide a song name or URL.')] });
        await handlePlay(client, message, query);
    },

    async slashExecute({ client, interaction }) {
        const query = interaction.options.getString('query');
        await interaction.deferReply();
        await handlePlay(client, interaction, query, true);
    },
};

async function handlePlay(client, ctx, query, isSlash = false) {
    const reply = isSlash ? (c) => ctx.editReply(c) : (c) => ctx.reply(c);
    const member = ctx.member;

    if (!member.voice?.channel) return reply({ embeds: [errorEmbed('Join a voice channel first.')] });

    const settings = getServerSettings(ctx.guild.id);
    if (!isRequestChannel(ctx.channel, settings))
        return reply({ embeds: [errorEmbed(`Music commands only work in <#${settings.request_channel_id}>.`)] });

    // Check Lavalink
    if (!client.shoukaku || client.shoukaku.nodes.size === 0)
        return reply({ embeds: [errorEmbed('No Lavalink nodes available. Make sure Lavalink is running.')] });

    let player = getPlayer(client, ctx.guild);
    if (!player) {
        try {
            player = await createPlayer(client, ctx.guild, member.voice.channel, ctx.channel);
        } catch (err) {
            return reply({ embeds: [errorEmbed(`Failed to join: ${err.message}`)] });
        }
    }

    // Blacklist check
    const blacklist = getBlacklistedSongs(ctx.guild.id);
    if (blacklist.some(kw => query.toLowerCase().includes(kw)))
        return reply({ embeds: [errorEmbed('This song/keyword is blacklisted.')] });

    // ─── Spotify ───
    const spotifyParsed = spotify.isConfigured ? spotify.parseLink(query) : null;
    if (spotifyParsed) {
        try {
            if (spotifyParsed.type === 'track') {
                const sTrack = await spotify.getTrack(spotifyParsed.id);
                const results = await GuildPlayer.search(client, sTrack.searchQuery, 1);
                if (!results.length) return reply({ embeds: [errorEmbed('No results for this Spotify track.')] });

                const t = results[0];
                t.requester = member;
                t.thumbnail = sTrack.thumbnail || t.thumbnail;
                player.enqueue(t);

                if (!player.playing) {
                    await player.play();
                    recordTrackPlay(ctx.guild.id, member.id, player.current.title, player.current.author, player.current.url);
                    return replyNowPlaying(reply, player, player.current);
                }
                return reply({ embeds: [successEmbed(`${E.ADD} Added **${t.title}** to queue. Position: ${player.queue.length}`)] });

            } else if (spotifyParsed.type === 'playlist') {
                const sTracks = await spotify.getPlaylistTracks(spotifyParsed.id);
                const loading = await reply({ embeds: [infoEmbed(`${E.FOLDER} Loading **${sTracks.length}** Spotify tracks...`)] });

                for (const st of sTracks) {
                    player.enqueue(new Track({
                        title: st.title,
                        author: st.artist,
                        duration: st.duration,
                        searchQuery: st.searchQuery,
                        requester: member,
                    }));
                }

                if (!player.playing) await player.play();
                const editFn = isSlash ? (c) => ctx.editReply(c) : (c) => loading.edit(c);
                return editFn({ embeds: [successEmbed(`${E.FOLDER} Added **${sTracks.length}** tracks from Spotify playlist.`)] });

            } else if (spotifyParsed.type === 'album') {
                const aTracks = await spotify.getAlbumTracks(spotifyParsed.id);
                for (const at of aTracks) {
                    player.enqueue(new Track({
                        title: at.title,
                        author: at.artist,
                        duration: at.duration,
                        searchQuery: at.searchQuery,
                        requester: member,
                    }));
                }
                if (!player.playing) await player.play();
                return reply({ embeds: [successEmbed(`${E.ALBUM} Added **${aTracks.length}** tracks from Spotify album.`)] });
            }
        } catch (err) {
            return reply({ embeds: [errorEmbed(`Spotify error: ${err.message}`)] });
        }
    }

    // ─── URL or Search via Lavalink ───
    try {
        const resolved = await GuildPlayer.resolve(client, query.startsWith('http') ? query : `ytsearch:${query}`);

        if (resolved.type === 'playlist') {
            resolved.tracks.forEach(t => { t.requester = member; });
            player.enqueue(resolved.tracks);
            if (!player.playing) await player.play();
            return reply({ embeds: [successEmbed(`${E.FOLDER} Added **${resolved.tracks.length}** tracks from **${resolved.name}**.`)] });
        }

        if (resolved.tracks.length === 0) return reply({ embeds: [errorEmbed('No results found.')] });

        const track = resolved.tracks[0];
        track.requester = member;
        player.enqueue(track);

        if (!player.playing) {
            await player.play();
            recordTrackPlay(ctx.guild.id, member.id, player.current.title, player.current.author, player.current.url);
            return replyNowPlaying(reply, player, player.current);
        }

        recordTrackPlay(ctx.guild.id, member.id, track.title, track.author, track.url);
        return reply({ embeds: [successEmbed(`${E.ADD} Added **${track.title}** to queue. Position: ${player.queue.length}`)] });
    } catch (err) {
        return reply({ embeds: [errorEmbed(`Search/play error: ${err.message}`)] });
    }
}

// ═══════════ PAUSE ═══════════
const pauseCommand = {
    name: 'pause', aliases: [], description: 'Pause the current track.', usage: 'pause', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('pause').setDescription('Pause the current track'),
    async execute({ client, message }) {
        const r = await ensureVoice(client, message, { needsPlaying: true }); if (!r) return;
        if (r.player.paused) return message.reply({ embeds: [errorEmbed('Already paused.')] });
        r.player.pause();
        message.reply({ embeds: [successEmbed(`${E.PAUSE} Paused.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p?.current) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        if (p.paused) return interaction.reply({ embeds: [errorEmbed('Already paused.')], ephemeral: true });
        p.pause(); interaction.reply({ embeds: [successEmbed(`${E.PAUSE} Paused.`)] });
    },
};

// ═══════════ RESUME ═══════════
const resumeCommand = {
    name: 'resume', aliases: ['unpause'], description: 'Resume the paused track.', usage: 'resume', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('resume').setDescription('Resume the paused track'),
    async execute({ client, message }) {
        const r = await ensureVoice(client, message, { needsPlaying: true }); if (!r) return;
        if (!r.player.paused) return message.reply({ embeds: [errorEmbed('Not paused.')] });
        r.player.resume();
        message.reply({ embeds: [successEmbed(`${E.PLAY} Resumed.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p?.current) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        if (!p.paused) return interaction.reply({ embeds: [errorEmbed('Not paused.')], ephemeral: true });
        p.resume(); interaction.reply({ embeds: [successEmbed(`${E.PLAY} Resumed.`)] });
    },
};

// ═══════════ SKIP ═══════════
const skipCommand = {
    name: 'skip', aliases: ['s', 'fs'], description: 'Skip the current track.', usage: 'skip', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('skip').setDescription('Skip the current track'),
    async execute({ client, message }) {
        const r = await ensureVoice(client, message, { needsPlaying: true }); if (!r) return;
        const title = r.player.current.title; r.player.skip();
        message.reply({ embeds: [successEmbed(`${E.SKIP} Skipped **${title}**.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p?.current) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        const t = p.current.title; p.skip();
        interaction.reply({ embeds: [successEmbed(`${E.SKIP} Skipped **${t}**.`)] });
    },
};

// ═══════════ STOP ═══════════
const stopCommand = {
    name: 'stop', aliases: ['dc', 'leave'], description: 'Stop and disconnect.', usage: 'stop', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('stop').setDescription('Stop playing and disconnect'),
    async execute({ client, message }) {
        const p = getPlayer(client, message.guild);
        if (!p) return message.reply({ embeds: [errorEmbed('Nothing playing.')] });
        p.destroy(); message.reply({ embeds: [successEmbed(`${E.STOP} Stopped and disconnected.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        p.destroy(); interaction.reply({ embeds: [successEmbed(`${E.STOP} Stopped and disconnected.`)] });
    },
};

// ═══════════ QUEUE ═══════════
const queueCommand = {
    name: 'queue', aliases: ['q'], description: 'View the current queue.', usage: 'queue', category: 'Music', cooldown: 5,
    slash: new SlashCommandBuilder().setName('queue').setDescription('View the current queue'),
    async execute({ client, message }) {
        const p = getPlayer(client, message.guild);
        if (!p?.current) return message.reply({ embeds: [errorEmbed('Nothing playing.')] });
        message.reply({ embeds: [buildQueueEmbed(p)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p?.current) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        interaction.reply({ embeds: [buildQueueEmbed(p)] });
    },
};

function buildQueueEmbed(player) {
    const cur = player.current;
    let desc = `**Now Playing:**\n${E.MUSIC_NOTE} [${truncate(cur.title, 50)}](${cur.url}) — \`${formatDuration(cur.duration)}\`\n\n`;
    if (player.queue.length > 0) {
        desc += '**Up Next:**\n';
        const tracks = player.queue.slice(0, 10);
        for (let i = 0; i < tracks.length; i++)
            desc += `\`${i + 1}.\` [${truncate(tracks[i].title, 40)}](${tracks[i].url}) — \`${formatDuration(tracks[i].duration)}\`\n`;
        if (player.queue.length > 10) desc += `\n*...and ${player.queue.length - 10} more tracks*`;
    } else {
        desc += '*Queue is empty.*';
    }
    const loopText = player.loop === 'off' ? 'Off' : player.loop === 'track' ? `${E.LOOP_TRACK} Track` : `${E.LOOP_QUEUE} Queue`;
    return new EmbedBuilder()
        .setTitle(`${E.QUEUE} Queue`)
        .setDescription(desc)
        .addFields(
            { name: 'Total', value: `${player.queue.length + 1}`, inline: true },
            { name: 'Duration', value: formatDuration(player.queueDuration + (cur.duration || 0)), inline: true },
            { name: 'Loop', value: loopText, inline: true },
        )
        .setColor(Colors.PRIMARY).setFooter({ text: 'Mnyelle Music' });
}

// ═══════════ NOWPLAYING ═══════════
const nowplayingCommand = {
    name: 'nowplaying', aliases: ['np', 'now'], description: 'Show current track.', usage: 'nowplaying', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('nowplaying').setDescription('Show the currently playing track'),
    async execute({ client, message }) {
        const p = getPlayer(client, message.guild);
        if (!p?.current) return message.reply({ embeds: [errorEmbed('Nothing playing.')] });
        await replyNowPlaying((o) => message.reply(o), p, p.current);
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p?.current) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        await replyNowPlaying((o) => interaction.reply(o), p, p.current);
    },
};

// ═══════════ VOLUME ═══════════
const volumeCommand = {
    name: 'volume', aliases: ['vol', 'v'], description: 'Set volume (1-150).', usage: 'volume <1-150>', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('volume').setDescription('Set playback volume')
        .addIntegerOption(o => o.setName('level').setDescription('Volume (1-150)').setRequired(true).setMinValue(1).setMaxValue(150)),
    async execute({ client, message, args }) {
        const r = await ensureVoice(client, message, { needsPlaying: true }); if (!r) return;
        const lvl = parseInt(args[0]);
        if (isNaN(lvl) || lvl < 1 || lvl > 150) return message.reply({ embeds: [errorEmbed('Volume: 1-150.')] });
        await r.player.setVolume(lvl);
        message.reply({ embeds: [successEmbed(`${E.VOLUME} Volume set to **${lvl}%**.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p?.current) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        const lvl = interaction.options.getInteger('level');
        await p.setVolume(lvl);
        interaction.reply({ embeds: [successEmbed(`${E.VOLUME} Volume set to **${lvl}%**.`)] });
    },
};

// ═══════════ LOOP ═══════════
const loopCommand = {
    name: 'loop', aliases: ['lp'], description: 'Cycle loop: off → track → queue.', usage: 'loop', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('loop').setDescription('Cycle loop mode'),
    async execute({ client, message }) {
        const r = await ensureVoice(client, message, { needsPlaying: true }); if (!r) return;
        const p = r.player;
        if (p.loop === 'off') { p.loop = 'track'; message.reply({ embeds: [successEmbed(`${E.LOOP_TRACK} Track loop **enabled**.`)] }); }
        else if (p.loop === 'track') { p.loop = 'queue'; message.reply({ embeds: [successEmbed(`${E.LOOP_QUEUE} Queue loop **enabled**.`)] }); }
        else { p.loop = 'off'; message.reply({ embeds: [successEmbed(`${E.LOOP_OFF} Loop **disabled**.`)] }); }
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p?.current) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        if (p.loop === 'off') { p.loop = 'track'; interaction.reply({ embeds: [successEmbed(`${E.LOOP_TRACK} Track loop **enabled**.`)] }); }
        else if (p.loop === 'track') { p.loop = 'queue'; interaction.reply({ embeds: [successEmbed(`${E.LOOP_QUEUE} Queue loop **enabled**.`)] }); }
        else { p.loop = 'off'; interaction.reply({ embeds: [successEmbed(`${E.LOOP_OFF} Loop **disabled**.`)] }); }
    },
};

// ═══════════ SHUFFLE ═══════════
const shuffleCommand = {
    name: 'shuffle', aliases: ['sh'], description: 'Shuffle the queue.', usage: 'shuffle', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('shuffle').setDescription('Shuffle the queue'),
    async execute({ client, message }) {
        const r = await ensureVoice(client, message, { needsPlayer: true }); if (!r) return;
        if (r.player.queue.length < 2) return message.reply({ embeds: [errorEmbed('Not enough tracks.')] });
        r.player.shuffle();
        message.reply({ embeds: [successEmbed(`${E.SHUFFLE} Shuffled **${r.player.queue.length}** tracks.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p || p.queue.length < 2) return interaction.reply({ embeds: [errorEmbed('Not enough tracks.')], ephemeral: true });
        p.shuffle(); interaction.reply({ embeds: [successEmbed(`${E.SHUFFLE} Shuffled **${p.queue.length}** tracks.`)] });
    },
};

// ═══════════ SEEK ═══════════
const seekCommand = {
    name: 'seek', aliases: [], description: 'Seek to position.', usage: 'seek <time>', category: 'Music', cooldown: 5,
    slash: new SlashCommandBuilder().setName('seek').setDescription('Seek to a position')
        .addStringOption(o => o.setName('time').setDescription('Time (e.g. 1:30)').setRequired(true)),
    async execute({ client, message, args }) {
        const r = await ensureVoice(client, message, { needsPlaying: true }); if (!r) return;
        const { parseTimeToMs } = require('../utils/helpers');
        const ms = parseTimeToMs(args[0]); if (ms === null) return message.reply({ embeds: [errorEmbed('Invalid time. Use `1:30` or `90`.')] });
        await r.player.seek(ms);
        message.reply({ embeds: [successEmbed(`${E.SEEK} Seeked to **${formatDuration(ms)}**.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p?.current) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        const { parseTimeToMs } = require('../utils/helpers');
        const ms = parseTimeToMs(interaction.options.getString('time'));
        if (ms === null) return interaction.reply({ embeds: [errorEmbed('Invalid time.')], ephemeral: true });
        await p.seek(ms); interaction.reply({ embeds: [successEmbed(`${E.SEEK} Seeked to **${formatDuration(ms)}**.`)] });
    },
};

// ═══════════ JOIN ═══════════
const joinCommand = {
    name: 'join', aliases: ['connect', 'j'], description: 'Join voice channel.', usage: 'join', category: 'Music', cooldown: 5,
    slash: new SlashCommandBuilder().setName('join').setDescription('Join your voice channel'),
    async execute({ client, message }) {
        if (!message.member.voice?.channel) return message.reply({ embeds: [errorEmbed('Join a voice channel.')] });
        if (getPlayer(client, message.guild)) return message.reply({ embeds: [errorEmbed('Already connected.')] });
        try {
            await createPlayer(client, message.guild, message.member.voice.channel, message.channel);
            message.reply({ embeds: [successEmbed(`${E.JOIN} Joined **${message.member.voice.channel.name}**.`)] });
        } catch (err) { message.reply({ embeds: [errorEmbed(`Failed: ${err.message}`)] }); }
    },
    async slashExecute({ client, interaction }) {
        if (!interaction.member.voice?.channel) return interaction.reply({ embeds: [errorEmbed('Join a voice channel.')], ephemeral: true });
        if (getPlayer(client, interaction.guild)) return interaction.reply({ embeds: [errorEmbed('Already connected.')], ephemeral: true });
        try {
            await createPlayer(client, interaction.guild, interaction.member.voice.channel, interaction.channel);
            interaction.reply({ embeds: [successEmbed(`${E.JOIN} Joined **${interaction.member.voice.channel.name}**.`)] });
        } catch (err) { interaction.reply({ embeds: [errorEmbed(`Failed: ${err.message}`)], ephemeral: true }); }
    },
};

// ═══════════ DISCONNECT ═══════════
const disconnectCommand = {
    name: 'disconnect', aliases: ['dis'], description: 'Disconnect from voice.', usage: 'disconnect', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('disconnect').setDescription('Disconnect from voice'),
    async execute({ client, message }) {
        const p = getPlayer(client, message.guild);
        if (!p) return message.reply({ embeds: [errorEmbed('Not connected.')] });
        p.destroy(); message.reply({ embeds: [successEmbed(`${E.LEAVE} Disconnected.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p) return interaction.reply({ embeds: [errorEmbed('Not connected.')], ephemeral: true });
        p.destroy(); interaction.reply({ embeds: [successEmbed(`${E.LEAVE} Disconnected.`)] });
    },
};

// ═══════════ AUTOPLAY ═══════════
const autoplayCommand = {
    name: 'autoplay', aliases: ['ap'], description: 'Toggle autoplay.', usage: 'autoplay', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('autoplay').setDescription('Toggle autoplay mode'),
    async execute({ client, message }) {
        const r = await ensureVoice(client, message, { needsPlayer: true }); if (!r) return;
        r.player.autoplay = !r.player.autoplay;
        message.reply({ embeds: [successEmbed(`${E.AUTOPLAY} Autoplay **${r.player.autoplay ? 'enabled' : 'disabled'}**.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        p.autoplay = !p.autoplay;
        interaction.reply({ embeds: [successEmbed(`${E.AUTOPLAY} Autoplay **${p.autoplay ? 'enabled' : 'disabled'}**.`)] });
    },
};

// ═══════════ REPLAY ═══════════
const replayCommand = {
    name: 'replay', aliases: ['restart'], description: 'Replay current track.', usage: 'replay', category: 'Music', cooldown: 5,
    slash: new SlashCommandBuilder().setName('replay').setDescription('Replay the current track'),
    async execute({ client, message }) {
        const r = await ensureVoice(client, message, { needsPlaying: true }); if (!r) return;
        await r.player.seek(0); message.reply({ embeds: [successEmbed(`${E.REPLAY} Replaying.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p?.current) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        await p.seek(0); interaction.reply({ embeds: [successEmbed(`${E.REPLAY} Replaying.`)] });
    },
};

// ═══════════ SEARCH ═══════════
const searchCommand = {
    name: 'search', aliases: ['find'], description: 'Search YouTube.', usage: 'search <query>', category: 'Music', cooldown: 5,
    slash: new SlashCommandBuilder().setName('search').setDescription('Search YouTube and pick')
        .addStringOption(o => o.setName('query').setDescription('Search query').setRequired(true)),
    async execute({ client, message, args }) {
        const q = args.join(' '); if (!q) return message.reply({ embeds: [errorEmbed('Provide a query.')] });
        await handleSearch(client, message, q);
    },
    async slashExecute({ client, interaction }) {
        await interaction.deferReply();
        await handleSearch(client, interaction, interaction.options.getString('query'), true);
    },
};

async function handleSearch(client, ctx, query, isSlash = false) {
    const reply = isSlash ? (c) => ctx.editReply(c) : (c) => ctx.reply(c);
    const results = await GuildPlayer.search(client, query, 5);
    if (!results.length) return reply({ embeds: [errorEmbed('No results.')] });

    const embed = new EmbedBuilder().setTitle(`${E.SEARCH} Results for "${truncate(query, 40)}"`).setColor(Colors.PRIMARY);
    results.forEach((r, i) => embed.addFields({ name: `${i + 1}. ${truncate(r.title, 50)}`, value: `${E.DURATION} ${formatDuration(r.duration)} | ${E.ARTIST} ${truncate(r.author, 25)}`, inline: false }));

    const msg = await reply({ embeds: [embed], components: [createSearchButtons(results.length)], fetchReply: true });
    const filter = (i) => i.customId.startsWith('raix_searchpick_') && i.user.id === (ctx.author || ctx.user).id;
    try {
        const col = await msg.awaitMessageComponent({ filter, time: 60000 });
        const idx = parseInt(col.customId.split('_')[2]);
        const track = results[idx]; track.requester = ctx.member;

        let player = getPlayer(client, ctx.guild);
        if (!player) {
            if (!ctx.member.voice?.channel) return col.update({ content: 'Join a voice channel.', embeds: [], components: [] });
            player = await createPlayer(client, ctx.guild, ctx.member.voice.channel, ctx.channel);
        }
        player.enqueue(track);
        if (!player.playing) {
            await player.play();
            const { embed: npEmbed } = createNowPlayingEmbed(player, player.current);
            await col.update({ embeds: [npEmbed], components: createPlayerButtons(player) });
        } else { await col.update({ embeds: [successEmbed(`${E.ADD} Added **${track.title}** to queue.`)], components: [] }); }
    } catch { try { await msg.edit({ components: [] }); } catch { } }
}

// ═══════════ VOTESKIP ═══════════
const voteskipCommand = {
    name: 'voteskip', aliases: ['vs'], description: 'Start vote skip.', usage: 'voteskip', category: 'Music', cooldown: 10,
    slash: new SlashCommandBuilder().setName('voteskip').setDescription('Start a vote skip'),
    async execute({ client, message }) {
        const r = await ensureVoice(client, message, { needsPlaying: true }); if (!r) return;
        const members = r.player.voiceChannel.members.filter(m => !m.user.bot).size;
        const req = Math.ceil(members * 0.5);
        client.voteSkips.set(message.guild.id, new Set());
        message.reply({ embeds: [infoEmbed(`${E.SKIP} Vote skip! Need **${req}** votes.`)], components: [createVoteSkipButton(0, req)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p?.current) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        const members = p.voiceChannel.members.filter(m => !m.user.bot).size;
        const req = Math.ceil(members * 0.5);
        client.voteSkips.set(interaction.guild.id, new Set());
        interaction.reply({ embeds: [infoEmbed(`${E.SKIP} Vote skip! Need **${req}** votes.`)], components: [createVoteSkipButton(0, req)] });
    },
};

// ═══════════ SLEEPTIMER ═══════════
const sleeptimerCommand = {
    name: 'sleeptimer', aliases: ['sleep', 'timer'], description: 'Set sleep timer.', usage: 'sleeptimer', category: 'Music', cooldown: 5,
    slash: new SlashCommandBuilder().setName('sleeptimer').setDescription('Set a sleep timer'),
    async execute({ client, message }) {
        if (!getPlayer(client, message.guild)) return message.reply({ embeds: [errorEmbed('Not connected.')] });
        message.reply({ embeds: [infoEmbed(`${E.TIMER} Select sleep timer:`)], components: [createSleepTimerButtons()] });
    },
    async slashExecute({ client, interaction }) {
        if (!getPlayer(client, interaction.guild)) return interaction.reply({ embeds: [errorEmbed('Not connected.')], ephemeral: true });
        interaction.reply({ embeds: [infoEmbed(`${E.TIMER} Select sleep timer:`)], components: [createSleepTimerButtons()] });
    },
};

// ═══════════ 24/7 ═══════════
const twentyFourSevenCommand = {
    name: '247', aliases: ['twentyfourseven', 'stay'], description: 'Toggle 24/7 mode.', usage: '247', category: 'Music', cooldown: 5,
    slash: new SlashCommandBuilder().setName('247').setDescription('Toggle 24/7 mode'),
    async execute({ client, message }) {
        const r = await ensureVoice(client, message, { needsPlayer: true }); if (!r) return;
        r.player.twentyFourSeven = !r.player.twentyFourSeven;
        message.reply({ embeds: [successEmbed(`${E.LOCK} 24/7 mode **${r.player.twentyFourSeven ? 'enabled' : 'disabled'}**.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p) return interaction.reply({ embeds: [errorEmbed('Not connected.')], ephemeral: true });
        p.twentyFourSeven = !p.twentyFourSeven;
        interaction.reply({ embeds: [successEmbed(`${E.LOCK} 24/7 mode **${p.twentyFourSeven ? 'enabled' : 'disabled'}**.`)] });
    },
};

// ═══════════ CLEARQUEUE ═══════════
const clearqueueCommand = {
    name: 'clearqueue', aliases: ['cq', 'clear'], description: 'Clear the queue.', usage: 'clearqueue', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('clearqueue').setDescription('Clear the queue'),
    async execute({ client, message }) {
        const p = getPlayer(client, message.guild);
        if (!p) return message.reply({ embeds: [errorEmbed('Nothing playing.')] });
        const c = p.queue.length; p.queue = [];
        message.reply({ embeds: [successEmbed(`${E.DELETE} Cleared **${c}** tracks.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        const c = p.queue.length; p.queue = [];
        interaction.reply({ embeds: [successEmbed(`${E.DELETE} Cleared **${c}** tracks.`)] });
    },
};

// ═══════════ REMOVE ═══════════
const removeCommand = {
    name: 'remove', aliases: ['rm'], description: 'Remove track by position.', usage: 'remove <pos>', category: 'Music', cooldown: 3,
    slash: new SlashCommandBuilder().setName('remove').setDescription('Remove a track from queue')
        .addIntegerOption(o => o.setName('position').setDescription('Position (1-based)').setRequired(true).setMinValue(1)),
    async execute({ client, message, args }) {
        const p = getPlayer(client, message.guild);
        if (!p) return message.reply({ embeds: [errorEmbed('Nothing playing.')] });
        const pos = parseInt(args[0]);
        if (isNaN(pos) || pos < 1 || pos > p.queue.length) return message.reply({ embeds: [errorEmbed(`Invalid. Queue has ${p.queue.length} tracks.`)] });
        const rm = p.queue.splice(pos - 1, 1)[0];
        message.reply({ embeds: [successEmbed(`${E.DELETE} Removed **${rm.title}** from #${pos}.`)] });
    },
    async slashExecute({ client, interaction }) {
        const p = getPlayer(client, interaction.guild);
        if (!p) return interaction.reply({ embeds: [errorEmbed('Nothing playing.')], ephemeral: true });
        const pos = interaction.options.getInteger('position');
        if (pos < 1 || pos > p.queue.length) return interaction.reply({ embeds: [errorEmbed(`Invalid position.`)], ephemeral: true });
        const rm = p.queue.splice(pos - 1, 1)[0];
        interaction.reply({ embeds: [successEmbed(`${E.DELETE} Removed **${rm.title}**.`)] });
    },
};

// Export command array AND helpers for other modules
const commandArray = [
    playCommand, pauseCommand, resumeCommand, skipCommand, stopCommand,
    queueCommand, nowplayingCommand, volumeCommand, loopCommand, shuffleCommand,
    seekCommand, joinCommand, disconnectCommand, autoplayCommand, replayCommand,
    searchCommand, voteskipCommand, sleeptimerCommand, twentyFourSevenCommand,
    clearqueueCommand, removeCommand,
];

commandArray.createNowPlayingEmbed = createNowPlayingEmbed;
commandArray.replyNowPlaying = replyNowPlaying;

module.exports = commandArray;
