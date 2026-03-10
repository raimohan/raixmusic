const express = require('express');
const path = require('path');
const fs = require('fs');
const {
    getGuildConfig,
    updateGuildConfig,
    getServerSettings,
    updateServerSetting,
    getGuildStats,
    getGuildHistory,
    getBlacklistedSongs,
    addBlacklistKeyword,
    removeBlacklistKeyword,
    clearBlacklist,
} = require('../utils/database');

function createDashboardServer(client) {
    const app = express();
    const secret = process.env.DASHBOARD_SECRET || '';
    const publicPath = path.join(__dirname, 'public');

    app.disable('x-powered-by');
    app.use(express.json({ limit: '1mb' }));
    app.use(express.urlencoded({ extended: true }));

    function isAuthorized(req) {
        if (!secret) return true;
        const token = req.query.secret || req.headers['x-dashboard-secret'] || req.body?.secret;
        return token === secret;
    }

    function requireAuth(req, res, next) {
        if (isAuthorized(req)) return next();
        return res.status(401).json({ ok: false, error: 'Unauthorized. Provide dashboard secret.' });
    }

    function getOverview() {
        const guilds = client?.guilds?.cache || new Map();
        const users = guilds.reduce ? guilds.reduce((acc, guild) => acc + (guild.memberCount || 0), 0) : 0;
        const players = client?.players?.size || 0;

        return {
            botName: client?.user?.username || 'Mnyelle Music',
            botTag: client?.user?.tag || 'Offline',
            guildCount: guilds.size || 0,
            userCount: users,
            activePlayers: players,
            ping: client?.ws?.ping ?? 0,
            uptimeMs: client?.uptime || 0,
            connectedAt: client?.readyTimestamp || null,
        };
    }

    function mapGuildBasic(guild) {
        const player = client.players.get(guild.id);
        return {
            id: guild.id,
            name: guild.name,
            icon: guild.iconURL({ size: 128 }) || null,
            memberCount: guild.memberCount || 0,
            hasPlayer: Boolean(player),
            nowPlaying: player?.current ? {
                title: player.current.title,
                author: player.current.author,
                duration: player.current.duration,
                url: player.current.url,
                thumbnail: player.current.thumbnail,
            } : null,
        };
    }

    function mapGuildDetail(guild) {
        const player = client.players.get(guild.id);
        const cfg = getGuildConfig(guild.id);
        const settings = getServerSettings(guild.id);
        const stats = getGuildStats(guild.id);
        const blacklist = getBlacklistedSongs(guild.id);

        return {
            guild: {
                id: guild.id,
                name: guild.name,
                icon: guild.iconURL({ size: 256 }) || null,
                memberCount: guild.memberCount || 0,
            },
            config: cfg,
            settings,
            blacklist,
            stats,
            player: player ? {
                playing: player.playing,
                paused: player.paused,
                loop: player.loop,
                autoplay: player.autoplay,
                volume: player.volume,
                queueLength: player.queue.length,
                current: player.current ? {
                    title: player.current.title,
                    author: player.current.author,
                    duration: player.current.duration,
                    url: player.current.url,
                    thumbnail: player.current.thumbnail,
                } : null,
                queue: player.queue.slice(0, 50).map(track => ({
                    title: track.title,
                    author: track.author,
                    duration: track.duration,
                    url: track.url,
                    thumbnail: track.thumbnail,
                })),
            } : null,
        };
    }

    app.get('/health', (_req, res) => {
        res.json({ ok: true, service: 'mnyelle-dashboard' });
    });

    app.get('/api/overview', requireAuth, (_req, res) => {
        res.json({ ok: true, data: getOverview() });
    });

    app.get('/api/guilds', requireAuth, (_req, res) => {
        const guilds = client.guilds.cache.map(mapGuildBasic);
        res.json({ ok: true, data: guilds });
    });

    app.get('/api/guilds/:guildId', requireAuth, (req, res) => {
        const guild = client.guilds.cache.get(req.params.guildId);
        if (!guild) {
            return res.status(404).json({ ok: false, error: 'Guild not found in client cache.' });
        }
        return res.json({ ok: true, data: mapGuildDetail(guild) });
    });

    app.post('/api/guilds/:guildId/config', requireAuth, (req, res) => {
        const guild = client.guilds.cache.get(req.params.guildId);
        if (!guild) {
            return res.status(404).json({ ok: false, error: 'Guild not found.' });
        }

        const { prefix } = req.body;
        if (typeof prefix !== 'string' || prefix.trim().length === 0 || prefix.length > 5) {
            return res.status(400).json({ ok: false, error: 'Prefix must be a string between 1 and 5 chars.' });
        }

        updateGuildConfig(guild.id, { prefix: prefix.trim() });
        return res.json({ ok: true });
    });

    app.post('/api/guilds/:guildId/settings', requireAuth, (req, res) => {
        const guild = client.guilds.cache.get(req.params.guildId);
        if (!guild) {
            return res.status(404).json({ ok: false, error: 'Guild not found.' });
        }

        const allowed = new Set([
            'default_volume',
            'max_queue_per_user',
            'allow_explicit',
            'announce_songs',
            'vote_skip_threshold',
            'twentyfour_seven',
            'auto_disconnect',
            'dj_role_id',
            'request_channel_id',
        ]);

        for (const [key, value] of Object.entries(req.body || {})) {
            if (!allowed.has(key)) continue;
            updateServerSetting(guild.id, key, value);
        }

        return res.json({ ok: true });
    });

    app.post('/api/guilds/:guildId/blacklist', requireAuth, (req, res) => {
        const guild = client.guilds.cache.get(req.params.guildId);
        if (!guild) {
            return res.status(404).json({ ok: false, error: 'Guild not found.' });
        }

        const action = req.body?.action;
        const keyword = (req.body?.keyword || '').trim();

        if (action === 'add') {
            if (!keyword) return res.status(400).json({ ok: false, error: 'Keyword required.' });
            addBlacklistKeyword(guild.id, keyword);
        } else if (action === 'remove') {
            if (!keyword) return res.status(400).json({ ok: false, error: 'Keyword required.' });
            removeBlacklistKeyword(guild.id, keyword);
        } else if (action === 'clear') {
            clearBlacklist(guild.id);
        } else {
            return res.status(400).json({ ok: false, error: 'Invalid action.' });
        }

        return res.json({ ok: true });
    });

    app.post('/api/guilds/:guildId/player', requireAuth, async (req, res) => {
        const guildId = req.params.guildId;
        const player = client.players.get(guildId);

        if (!player) {
            return res.status(404).json({ ok: false, error: 'No active player for this guild.' });
        }

        const action = req.body?.action;

        try {
            if (action === 'pause') player.pause();
            else if (action === 'resume') player.resume();
            else if (action === 'skip') player.skip();
            else if (action === 'stop') player.stop();
            else if (action === 'shuffle') player.shuffle();
            else if (action === 'loop') {
                const loop = req.body?.loop;
                if (!['off', 'track', 'queue'].includes(loop)) {
                    return res.status(400).json({ ok: false, error: 'Invalid loop mode.' });
                }
                player.loop = loop;
            } else if (action === 'autoplay') {
                player.autoplay = !player.autoplay;
            } else if (action === 'volume') {
                const volume = Number(req.body?.volume);
                if (Number.isNaN(volume) || volume < 1 || volume > 150) {
                    return res.status(400).json({ ok: false, error: 'Volume must be between 1 and 150.' });
                }
                await player.setVolume(volume);
            } else {
                return res.status(400).json({ ok: false, error: 'Invalid player action.' });
            }

            return res.json({ ok: true });
        } catch (error) {
            return res.status(500).json({ ok: false, error: error.message || 'Player action failed.' });
        }
    });

    app.get('/api/guilds/:guildId/history', requireAuth, (req, res) => {
        const guild = client.guilds.cache.get(req.params.guildId);
        if (!guild) {
            return res.status(404).json({ ok: false, error: 'Guild not found.' });
        }
        const limit = Math.min(Number(req.query.limit) || 50, 200);
        const history = getGuildHistory(guild.id, limit);
        return res.json({ ok: true, data: history });
    });

    app.get('/tts/:id', (req, res) => {
        const ttsMap = client?._ttsFiles;
        const file = ttsMap?.get(req.params.id);
        if (!file || !fs.existsSync(file)) {
            return res.status(404).send('Not found');
        }
        res.setHeader('Content-Type', 'audio/mpeg');
        return fs.createReadStream(file).pipe(res);
    });

    app.use(express.static(publicPath));
    app.get('*', (_req, res) => {
        res.sendFile(path.join(publicPath, 'index.html'));
    });

    return app;
}

function startDashboard(client) {
    const app = createDashboardServer(client);
    const port = Number(process.env.DASHBOARD_PORT) || 3000;

    const server = app.listen(port, () => {
        console.log(`  ✓ Dashboard online at http://localhost:${port}`);
    });

    return { app, server };
}

module.exports = { createDashboardServer, startDashboard };