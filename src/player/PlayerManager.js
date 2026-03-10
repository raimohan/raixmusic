/**
 * Mnyelle Music — Player Manager (Lavalink via Shoukaku v4)
 * Full Lavalink streaming — no yt-dlp for playback.
 * yt-dlp is only used in download.js for MP3 downloads.
 */

const E = require('../utils/emojis');

/**
 * Represents a single track in the queue
 */
class Track {
    constructor({ title, author, url, duration, thumbnail, requester, searchQuery, encoded }) {
        this.title = title || 'Unknown';
        this.author = author || 'Unknown';
        this.url = url || '';
        this.duration = duration || 0; // milliseconds
        this.thumbnail = thumbnail || '';
        this.requester = requester || null;
        this.searchQuery = searchQuery || '';
        /** @type {string} Lavalink encoded track string */
        this.encoded = encoded || '';
    }

    /**
     * Create Track from Lavalink track data
     */
    static fromLavalink(lavalinkTrack, requester = null) {
        const info = lavalinkTrack.info;
        return new Track({
            title: info.title || 'Unknown',
            author: info.author || 'Unknown',
            url: info.uri || '',
            duration: info.length || 0,
            thumbnail: info.artworkUrl || `https://img.youtube.com/vi/${info.identifier}/hqdefault.jpg`,
            requester,
            encoded: lavalinkTrack.encoded,
        });
    }
}

/**
 * Guild music player — manages queue, Lavalink player, and playback state
 */
class GuildPlayer {
    constructor(client, guild, voiceChannel, textChannel, shoukakuPlayer) {
        this.client = client;
        this.guild = guild;
        this.voiceChannel = voiceChannel;
        this.textChannel = textChannel;

        /** @type {import('shoukaku').Player} */
        this.player = shoukakuPlayer;

        /** @type {Track[]} */
        this.queue = [];
        /** @type {Track|null} */
        this.current = null;
        /** @type {Track[]} */
        this.history = [];

        this.volume = client.config.DEFAULT_VOLUME || 80;
        this.loop = 'off'; // 'off' | 'track' | 'queue'
        this.autoplay = false;
        this.paused = false;
        this.playing = false;
        this.twentyFourSeven = false;

        this._inactivityTimeout = null;

        this._setupListeners();

        // Set initial volume
        this.player.setGlobalVolume(this.volume);
    }

    _setupListeners() {
        // Track ends
        this.player.on('end', (data) => {
            // 'replaced' means a new track was loaded immediately (e.g. playTrack called)
            // 'stopped' = manual stop/skip, 'finished' = song ended naturally
            // 'cleanup' = node shutdown
            if (data.reason === 'replaced') return;
            this._onTrackEnd();
        });

        // Track gets stuck
        this.player.on('stuck', () => {
            console.warn(`[Player] Track stuck in guild ${this.guild.id}, skipping...`);
            this._onTrackEnd();
        });

        // Player error
        this.player.on('exception', (data) => {
            console.error(`[Player] Exception in guild ${this.guild.id}:`, data.message);
            this.textChannel.send({
                embeds: [{
                    description: `${E.WARNING} Playback error: ${data.message || 'Unknown error'}`,
                    color: 0xFF0000,
                }],
            }).catch(() => { });
            this._onTrackEnd();
        });

        // WebSocket closed (voice disconnect)
        this.player.on('closed', (data) => {
            // Code 4014 = disconnected by user/bot
            if (data.code === 4014) {
                this.destroy();
            }
        });
    }

    /**
     * Add track(s) to queue
     */
    enqueue(tracks) {
        if (Array.isArray(tracks)) {
            this.queue.push(...tracks);
        } else {
            this.queue.push(tracks);
        }
        this._clearInactivity();
    }

    /**
     * Start playing — dequeue and play next track via Lavalink
     * @param {boolean} announce - If true, send Now Playing embed to text channel
     */
    async play(announce = false) {
        if (this.queue.length === 0) {
            this.current = null;
            this.playing = false;

            if (!this.twentyFourSeven) {
                this._startInactivity();
            }
            return;
        }

        const track = this.queue.shift();
        if (!track) return;

        this.current = track;
        this.playing = true;
        this.paused = false;

        if (this.history.length > 50) this.history.shift();
        this.history.push(track);

        this._clearInactivity();

        try {
            // If we have an encoded track string, use it directly
            if (track.encoded) {
                await this.player.playTrack({ track: { encoded: track.encoded } });
            } else {
                // Otherwise search for the track via Lavalink
                const node = this.client.shoukaku.options.nodeResolver
                    ? this.client.shoukaku.options.nodeResolver(this.client.shoukaku.nodes)
                    : this.client.shoukaku.nodes.values().next().value;

                if (!node) {
                    throw new Error('No Lavalink nodes available');
                }

                const query = track.url || `ytsearch:${track.searchQuery || track.title} ${track.author}`;
                const result = await node.rest.resolve(query);

                if (!result?.data || (Array.isArray(result.data) && result.data.length === 0)) {
                    throw new Error('No results found');
                }

                const lavalinkTrack = Array.isArray(result.data) ? result.data[0] : result.data;
                track.encoded = lavalinkTrack.encoded;

                // Update track info from Lavalink if available
                if (lavalinkTrack.info) {
                    track.title = lavalinkTrack.info.title || track.title;
                    track.author = lavalinkTrack.info.author || track.author;
                    track.url = lavalinkTrack.info.uri || track.url;
                    track.duration = lavalinkTrack.info.length || track.duration;
                    track.thumbnail = lavalinkTrack.info.artworkUrl || track.thumbnail;
                }

                await this.player.playTrack({ track: { encoded: lavalinkTrack.encoded } });
            }

            // Send Now Playing embed for auto-queued plays (skip, track end)
            if (announce) {
                this._sendNowPlaying();
            }
        } catch (err) {
            console.error(`[Player] Play error:`, err.message);
            this.textChannel.send({
                embeds: [{
                    description: `${E.WARNING} Failed to play **${track.title}**: ${err.message}`,
                    color: 0xFF0000,
                }],
            }).catch(() => { });
            // Try next track
            this._onTrackEnd();
        }
    }

    /**
     * Send a Now Playing embed to the text channel (for auto-queued tracks)
     */
    _sendNowPlaying() {
        if (!this.current || !this.textChannel) return;
        try {
            const { createNowPlayingEmbed } = require('../commands/music');
            const { createPlayerButtons } = require('./buttons');
            const { embed } = createNowPlayingEmbed(this, this.current);
            this.textChannel.send({ embeds: [embed], components: createPlayerButtons(this) }).catch(() => { });
        } catch (err) {
            console.error('[Player] Error sending Now Playing embed:', err.message);
        }
    }

    // ═══════════ Search via Lavalink ═══════════

    /**
     * Search for tracks using Lavalink
     */
    static async search(client, query, count = 5, source = 'ytsearch') {
        const node = client.shoukaku.nodes.values().next().value;
        if (!node) throw new Error('No Lavalink nodes available');

        const searchQuery = query.startsWith('http') ? query : `${source}:${query}`;
        const result = await node.rest.resolve(searchQuery);

        if (!result?.data) return [];

        // Handle different result types
        let tracks = [];
        if (result.loadType === 'track') {
            tracks = [result.data];
        } else if (result.loadType === 'search') {
            tracks = result.data.slice(0, count);
        } else if (result.loadType === 'playlist') {
            tracks = result.data.tracks || [];
        }

        return tracks.map(t => Track.fromLavalink(t));
    }

    /**
     * Resolve a single URL/track via Lavalink
     */
    static async resolve(client, query) {
        const node = client.shoukaku.nodes.values().next().value;
        if (!node) throw new Error('No Lavalink nodes available');

        const result = await node.rest.resolve(query);

        if (!result?.data) throw new Error('No results found');

        if (result.loadType === 'track') {
            return { type: 'track', tracks: [Track.fromLavalink(result.data)] };
        } else if (result.loadType === 'search') {
            return { type: 'search', tracks: result.data.map(t => Track.fromLavalink(t)) };
        } else if (result.loadType === 'playlist') {
            const playlistTracks = (result.data.tracks || []).map(t => Track.fromLavalink(t));
            return { type: 'playlist', tracks: playlistTracks, name: result.data.info?.name || 'Playlist' };
        } else if (result.loadType === 'empty' || result.loadType === 'error') {
            throw new Error(result.data?.message || 'No results found');
        }

        return { type: 'unknown', tracks: [] };
    }

    // ═══════════ Lavalink Filters ═══════════

    async setFilter(filterData) {
        await this.player.setFilters(filterData);
    }

    async clearFilters() {
        await this.player.clearFilters();
    }

    // ═══════════ Playback Controls ═══════════

    pause() {
        this.player.setPaused(true);
        this.paused = true;
    }

    resume() {
        this.player.setPaused(false);
        this.paused = false;
    }

    skip() {
        this.player.stopTrack();
    }

    stop() {
        this.queue = [];
        this.autoplay = false;
        this.loop = 'off';
        this.player.stopTrack();
    }

    async setVolume(vol) {
        this.volume = Math.max(0, Math.min(vol, 150));
        await this.player.setGlobalVolume(this.volume);
    }

    shuffle() {
        for (let i = this.queue.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
        }
    }

    async seek(positionMs) {
        await this.player.seekTo(positionMs);
    }

    // ═══════════ Track End Handler ═══════════

    _onTrackEnd() {
        // Handle loop modes
        if (this.loop === 'track' && this.current) {
            this.queue.unshift(this.current);
            this.play(true);
            return;
        }

        if (this.loop === 'queue' && this.current) {
            this.queue.push(this.current);
            this.play(true);
            return;
        }

        // Play next
        if (this.queue.length > 0) {
            this.play(true);
        } else if (this.autoplay && this.current) {
            this._autoplayNext();
        } else {
            this.current = null;
            this.playing = false;

            if (!this.twentyFourSeven) {
                this._startInactivity();
            }
        }
    }

    async _autoplayNext() {
        if (!this.current) return;
        try {
            const results = await GuildPlayer.search(
                this.client,
                `${this.current.title} ${this.current.author} music`,
                3
            );
            const next = results.find(r => r.url !== this.current.url) || results[0];
            if (next) {
                next.requester = this.client.user;
                this.queue.push(next);
                this.play(true);
            } else {
                this.current = null;
                this.playing = false;
            }
        } catch {
            this.current = null;
            this.playing = false;
        }
    }

    // ═══════════ Inactivity ═══════════

    _startInactivity() {
        this._clearInactivity();
        const timeout = (this.client.config.INACTIVITY_TIMEOUT || 120) * 1000;
        this._inactivityTimeout = setTimeout(() => {
            if (!this.playing && !this.twentyFourSeven) {
                this.textChannel.send({
                    embeds: [{
                        description: `${E.STOP} Left due to inactivity.`,
                        color: 0x000000,
                    }],
                }).catch(() => { });
                this.destroy();
            }
        }, timeout);
    }

    _clearInactivity() {
        if (this._inactivityTimeout) {
            clearTimeout(this._inactivityTimeout);
            this._inactivityTimeout = null;
        }
    }

    // ═══════════ Player Info ═══════════

    get position() {
        return this.player.position || 0;
    }

    get queueDuration() {
        return this.queue.reduce((acc, t) => acc + (t.duration || 0), 0);
    }

    // ═══════════ Cleanup ═══════════

    destroy() {
        this._clearInactivity();
        this.queue = [];
        this.current = null;
        this.playing = false;

        try {
            this.client.shoukaku.leaveVoiceChannel(this.guild.id);
        } catch { }

        this.client.players.delete(this.guild.id);
    }
}

// ═══════════ Factory Functions ═══════════

function getPlayer(client, guild) {
    return client.players.get(guild.id);
}

async function createPlayer(client, guild, voiceChannel, textChannel) {
    // Destroy existing player if any
    const existing = client.players.get(guild.id);
    if (existing) existing.destroy();

    // Get the first available Lavalink node
    const node = client.shoukaku.nodes.values().next().value;
    if (!node) throw new Error('No Lavalink nodes available. Make sure Lavalink is running.');

    // Join voice channel via Shoukaku
    const shoukakuPlayer = await client.shoukaku.joinVoiceChannel({
        guildId: guild.id,
        channelId: voiceChannel.id,
        shardId: guild.shardId || 0,
        deaf: true,
    });

    const guildPlayer = new GuildPlayer(client, guild, voiceChannel, textChannel, shoukakuPlayer);
    client.players.set(guild.id, guildPlayer);
    return guildPlayer;
}

module.exports = { Track, GuildPlayer, getPlayer, createPlayer };
