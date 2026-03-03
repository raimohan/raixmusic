/**
 * RaiX Music — Web Dashboard (Express)
 * Provides a web interface for bot status, guild management, and queue control.
 */

const express = require('express');
const path = require('path');
const chalk = require('chalk');
const { getGuildConfig, getServerSettings, updateServerSetting, getGuildStats, updateGuildConfig } = require('../utils/database');
const { getPlayer } = require('../player/PlayerManager');

class Dashboard {
    constructor(client) {
        this.client = client;
        this.app = express();
        this.port = parseInt(process.env.DASHBOARD_PORT) || 3000;
        this.secret = process.env.DASHBOARD_SECRET || 'raix-secret';

        this._setup();
    }

    _setup() {
        this.app.use(express.json());
        this.app.use(express.urlencoded({ extended: true }));

        // Serve static files
        this.app.use('/static', express.static(path.join(__dirname, 'dashboard', 'public')));

        // ═══════════ API Routes ═══════════

        // Bot info
        this.app.get('/api/status', (req, res) => {
            res.json({
                online: true,
                guilds: this.client.guilds.cache.size,
                users: this.client.guilds.cache.reduce((a, g) => a + g.memberCount, 0),
                players: this.client.players.size,
                uptime: this.client.uptime,
                ping: this.client.ws.ping,
                lavalink: {
                    nodes: this.client.shoukaku?.nodes.size || 0,
                    connected: [...(this.client.shoukaku?.nodes.values() || [])].some(n => n.state === 1),
                },
            });
        });

        // Get guilds list
        this.app.get('/api/guilds', this._auth.bind(this), (req, res) => {
            const guilds = this.client.guilds.cache.map(g => ({
                id: g.id,
                name: g.name,
                icon: g.iconURL({ size: 64 }),
                memberCount: g.memberCount,
                hasPlayer: this.client.players.has(g.id),
            }));
            res.json(guilds);
        });

        // Get guild details
        this.app.get('/api/guilds/:id', this._auth.bind(this), (req, res) => {
            const guild = this.client.guilds.cache.get(req.params.id);
            if (!guild) return res.status(404).json({ error: 'Guild not found' });

            const config = getGuildConfig(guild.id);
            const settings = getServerSettings(guild.id);
            const stats = getGuildStats(guild.id);
            const player = getPlayer(this.client, guild);

            res.json({
                id: guild.id,
                name: guild.name,
                icon: guild.iconURL({ size: 128 }),
                memberCount: guild.memberCount,
                config,
                settings,
                stats: { total: stats.total, topSongs: stats.topSongs.slice(0, 5), topUsers: stats.topUsers.slice(0, 5) },
                player: player ? {
                    playing: player.playing,
                    paused: player.paused,
                    current: player.current ? {
                        title: player.current.title,
                        author: player.current.author,
                        url: player.current.url,
                        duration: player.current.duration,
                        thumbnail: player.current.thumbnail,
                        position: player.position,
                    } : null,
                    queue: player.queue.slice(0, 20).map(t => ({
                        title: t.title, author: t.author, duration: t.duration,
                    })),
                    queueLength: player.queue.length,
                    volume: player.volume,
                    loop: player.loop,
                    autoplay: player.autoplay,
                } : null,
            });
        });

        // Update guild settings
        this.app.patch('/api/guilds/:id/settings', this._auth.bind(this), (req, res) => {
            const guild = this.client.guilds.cache.get(req.params.id);
            if (!guild) return res.status(404).json({ error: 'Guild not found' });

            const allowedSettings = [
                'default_volume', 'max_queue_per_user', 'allow_explicit',
                'announce_songs', 'vote_skip_threshold', 'auto_disconnect', 'twentyfour_seven',
            ];

            for (const [key, value] of Object.entries(req.body)) {
                if (allowedSettings.includes(key)) {
                    updateServerSetting(guild.id, key, value);
                }
            }

            res.json({ success: true, settings: getServerSettings(guild.id) });
        });

        // Update guild prefix
        this.app.patch('/api/guilds/:id/prefix', this._auth.bind(this), (req, res) => {
            const guild = this.client.guilds.cache.get(req.params.id);
            if (!guild) return res.status(404).json({ error: 'Guild not found' });
            if (!req.body.prefix || req.body.prefix.length > 5) return res.status(400).json({ error: 'Invalid prefix' });

            updateGuildConfig(guild.id, { prefix: req.body.prefix });
            res.json({ success: true, prefix: req.body.prefix });
        });

        // Player control
        this.app.post('/api/guilds/:id/player/:action', this._auth.bind(this), (req, res) => {
            const guild = this.client.guilds.cache.get(req.params.id);
            if (!guild) return res.status(404).json({ error: 'Guild not found' });

            const player = getPlayer(this.client, guild);
            if (!player) return res.status(404).json({ error: 'No player active' });

            switch (req.params.action) {
                case 'pause': player.pause(); break;
                case 'resume': player.resume(); break;
                case 'skip': player.skip(); break;
                case 'stop': player.destroy(); break;
                case 'shuffle': player.shuffle(); break;
                case 'loop':
                    if (player.loop === 'off') player.loop = 'track';
                    else if (player.loop === 'track') player.loop = 'queue';
                    else player.loop = 'off';
                    break;
                case 'volume':
                    const vol = parseInt(req.body.volume);
                    if (!isNaN(vol) && vol >= 0 && vol <= 150) player.setVolume(vol);
                    break;
                default:
                    return res.status(400).json({ error: 'Unknown action' });
            }

            res.json({ success: true });
        });

        // ═══════════ Main Dashboard Page ═══════════
        this.app.get('/', (req, res) => {
            res.send(this._renderDashboard());
        });

        // Guild page
        this.app.get('/guild/:id', this._auth.bind(this), (req, res) => {
            const guild = this.client.guilds.cache.get(req.params.id);
            if (!guild) return res.status(404).send('Guild not found');
            res.send(this._renderGuildPage(guild));
        });
    }

    _auth(req, res, next) {
        const token = req.headers.authorization || req.query.secret;
        if (token === this.secret || token === `Bearer ${this.secret}`) {
            return next();
        }
        res.status(401).json({ error: 'Unauthorized. Provide ?secret= or Authorization header.' });
    }

    start() {
        this.app.listen(this.port, () => {
            console.log(chalk.green(`  ✓ Dashboard running on http://localhost:${this.port}`));
        });
    }

    // ═══════════ HTML Renderers ═══════════

    _renderDashboard() {
        const guilds = this.client.guilds.cache;
        const activePlayers = this.client.players.size;

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>RaiX Music — Dashboard</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap" rel="stylesheet">
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        :root {
            --bg: #0a0a0f; --surface: #12121a; --surface2: #1a1a26;
            --border: rgba(255,255,255,0.06); --text: #e4e4e7; --text2: #71717a;
            --primary: #8b5cf6; --primary2: #a78bfa; --accent: #06b6d4;
            --success: #22c55e; --danger: #ef4444; --glow: rgba(139,92,246,0.15);
        }
        body {
            font-family: 'Inter', sans-serif; background: var(--bg); color: var(--text);
            min-height: 100vh; overflow-x: hidden;
        }
        .bg-pattern {
            position: fixed; inset: 0; z-index: 0;
            background: radial-gradient(ellipse at top, rgba(139,92,246,0.08) 0%, transparent 50%),
                        radial-gradient(ellipse at bottom right, rgba(6,182,212,0.06) 0%, transparent 50%);
        }
        .container { max-width: 1200px; margin: 0 auto; padding: 0 24px; position: relative; z-index: 1; }
        header {
            padding: 32px 0; border-bottom: 1px solid var(--border);
            display: flex; align-items: center; justify-content: space-between;
        }
        .logo { display: flex; align-items: center; gap: 12px; }
        .logo-icon {
            width: 48px; height: 48px; border-radius: 14px; display: flex; align-items: center; justify-content: center;
            background: linear-gradient(135deg, var(--primary), var(--accent)); font-size: 24px;
            box-shadow: 0 8px 32px rgba(139,92,246,0.3);
        }
        .logo h1 { font-size: 24px; font-weight: 800; }
        .logo span { color: var(--primary2); }
        .badge {
            padding: 6px 16px; border-radius: 100px; font-size: 12px; font-weight: 600; letter-spacing: 0.5px;
            background: rgba(34,197,94,0.15); color: var(--success); border: 1px solid rgba(34,197,94,0.2);
        }

        .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 20px; margin: 40px 0; }
        .stat-card {
            background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
            padding: 28px; transition: all 0.3s; position: relative; overflow: hidden;
        }
        .stat-card::before {
            content: ''; position: absolute; top: 0; left: 0; right: 0; height: 2px;
            background: linear-gradient(90deg, var(--primary), var(--accent)); opacity: 0; transition: opacity 0.3s;
        }
        .stat-card:hover { transform: translateY(-4px); border-color: var(--primary); box-shadow: 0 16px 48px var(--glow); }
        .stat-card:hover::before { opacity: 1; }
        .stat-icon { font-size: 28px; margin-bottom: 12px; }
        .stat-value { font-size: 36px; font-weight: 800; line-height: 1; margin-bottom: 4px;
            background: linear-gradient(135deg, var(--text), var(--primary2)); -webkit-background-clip: text; -webkit-text-fill-color: transparent;
        }
        .stat-label { color: var(--text2); font-size: 13px; font-weight: 500; text-transform: uppercase; letter-spacing: 1px; }

        h2 { font-size: 22px; font-weight: 700; margin: 40px 0 20px; display: flex; align-items: center; gap: 10px; }
        h2 .icon { font-size: 24px; }

        .guild-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; margin-bottom: 60px; }
        .guild-card {
            background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
            padding: 20px; display: flex; align-items: center; gap: 16px; cursor: pointer;
            transition: all 0.3s; text-decoration: none; color: var(--text);
        }
        .guild-card:hover { transform: translateY(-2px); border-color: var(--primary); box-shadow: 0 12px 40px var(--glow); }
        .guild-avatar {
            width: 52px; height: 52px; border-radius: 14px; background: var(--surface2);
            display: flex; align-items: center; justify-content: center; font-size: 20px; font-weight: 700;
            flex-shrink: 0; overflow: hidden;
        }
        .guild-avatar img { width: 100%; height: 100%; object-fit: cover; }
        .guild-info { flex: 1; min-width: 0; }
        .guild-name { font-weight: 600; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .guild-meta { display: flex; gap: 16px; margin-top: 4px; color: var(--text2); font-size: 12px; }
        .player-badge {
            padding: 4px 10px; border-radius: 100px; font-size: 11px; font-weight: 600;
            background: rgba(139,92,246,0.15); color: var(--primary2); border: 1px solid rgba(139,92,246,0.2);
        }
        .player-badge.inactive { background: rgba(255,255,255,0.05); color: var(--text2); border-color: var(--border); }

        footer {
            text-align: center; padding: 40px 0; border-top: 1px solid var(--border);
            color: var(--text2); font-size: 13px;
        }
        footer a { color: var(--primary2); text-decoration: none; }

        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
        .live-dot {
            width: 8px; height: 8px; border-radius: 50%; background: var(--success);
            display: inline-block; animation: pulse 2s infinite; margin-right: 6px;
        }
    </style>
</head>
<body>
    <div class="bg-pattern"></div>
    <div class="container">
        <header>
            <div class="logo">
                <div class="logo-icon">🎵</div>
                <h1>Rai<span>X</span> Music</h1>
            </div>
            <div class="badge"><span class="live-dot"></span> ONLINE</div>
        </header>

        <div class="stats-grid">
            <div class="stat-card">
                <div class="stat-icon">🏠</div>
                <div class="stat-value">${guilds.size}</div>
                <div class="stat-label">Servers</div>
            </div>
            <div class="stat-card">
                <div class="stat-icon">👥</div>
                <div class="stat-value">${guilds.reduce((a, g) => a + g.memberCount, 0).toLocaleString()}</div>
                <div class="stat-label">Users</div>
            </div>
            <div class="stat-card">
                <div class="stat-icon">🎵</div>
                <div class="stat-value">${activePlayers}</div>
                <div class="stat-label">Active Players</div>
            </div>
            <div class="stat-card">
                <div class="stat-icon">⏱️</div>
                <div class="stat-value">${this._formatUptime(this.client.uptime)}</div>
                <div class="stat-label">Uptime</div>
            </div>
            <div class="stat-card">
                <div class="stat-icon">🏓</div>
                <div class="stat-value">${Math.round(this.client.ws.ping)}ms</div>
                <div class="stat-label">API Latency</div>
            </div>
        </div>

        <h2><span class="icon">🏠</span> Servers</h2>
        <div class="guild-grid">
            ${guilds.map(g => {
            const hasPlayer = this.client.players.has(g.id);
            const icon = g.iconURL({ size: 64 });
            const initial = g.name.charAt(0).toUpperCase();
            return `
                <a class="guild-card" href="/guild/${g.id}?secret=${this.secret}">
                    <div class="guild-avatar">
                        ${icon ? `<img src="${icon}" alt="${g.name}">` : initial}
                    </div>
                    <div class="guild-info">
                        <div class="guild-name">${g.name}</div>
                        <div class="guild-meta">
                            <span>👥 ${g.memberCount}</span>
                        </div>
                    </div>
                    <span class="player-badge ${hasPlayer ? '' : 'inactive'}">
                        ${hasPlayer ? '🎵 Playing' : '—'}
                    </span>
                </a>`;
        }).join('')}
        </div>

        <footer>
            <p>RaiX Music v2.0.0 — <a href="https://discord.gg/5tUh6aktZw">Discord</a> • <a href="https://raixdev.tech">Website</a></p>
            <p style="margin-top:6px">© RaiX Development™ 2026</p>
        </footer>
    </div>
</body>
</html>`;
    }

    _renderGuildPage(guild) {
        const config = getGuildConfig(guild.id);
        const settings = getServerSettings(guild.id);
        const stats = getGuildStats(guild.id);
        const player = getPlayer(this.client, guild);

        const icon = guild.iconURL({ size: 128 }) || '';
        const playerHTML = player ? this._renderPlayerSection(player) : '<div class="empty-state">🔇 No active player</div>';

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${guild.name} — RaiX Music Dashboard</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap" rel="stylesheet">
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        :root {
            --bg: #0a0a0f; --surface: #12121a; --surface2: #1a1a26;
            --border: rgba(255,255,255,0.06); --text: #e4e4e7; --text2: #71717a;
            --primary: #8b5cf6; --primary2: #a78bfa; --accent: #06b6d4;
            --success: #22c55e; --danger: #ef4444; --glow: rgba(139,92,246,0.15);
        }
        body { font-family: 'Inter', sans-serif; background: var(--bg); color: var(--text); min-height: 100vh; }
        .bg-pattern {
            position: fixed; inset: 0; z-index: 0;
            background: radial-gradient(ellipse at top, rgba(139,92,246,0.08) 0%, transparent 50%),
                        radial-gradient(ellipse at bottom right, rgba(6,182,212,0.06) 0%, transparent 50%);
        }
        .container { max-width: 1000px; margin: 0 auto; padding: 0 24px; position: relative; z-index: 1; }

        .back-link { display: inline-flex; align-items: center; gap: 8px; color: var(--text2); text-decoration: none; padding: 24px 0; font-size: 14px; transition: color 0.2s; }
        .back-link:hover { color: var(--primary2); }

        .guild-header {
            display: flex; align-items: center; gap: 20px; padding: 32px;
            background: var(--surface); border: 1px solid var(--border); border-radius: 20px; margin-bottom: 32px;
        }
        .guild-header img { width: 80px; height: 80px; border-radius: 20px; }
        .guild-header-info h1 { font-size: 28px; font-weight: 800; }
        .guild-header-info p { color: var(--text2); margin-top: 4px; }

        .section { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 28px; margin-bottom: 20px; }
        .section h2 { font-size: 18px; font-weight: 700; margin-bottom: 20px; display: flex; align-items: center; gap: 10px; }

        .settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 16px; }
        .setting-item {
            display: flex; justify-content: space-between; align-items: center;
            padding: 14px 18px; background: var(--surface2); border-radius: 12px;
        }
        .setting-label { font-size: 13px; font-weight: 500; color: var(--text2); }
        .setting-value { font-size: 14px; font-weight: 600; color: var(--primary2); }

        .player-section { background: linear-gradient(135deg, var(--surface), rgba(139,92,246,0.05)); }
        .now-playing { display: flex; gap: 20px; align-items: center; }
        .np-thumb { width: 100px; height: 100px; border-radius: 14px; object-fit: cover; background: var(--surface2); flex-shrink: 0; }
        .np-info { flex: 1; }
        .np-title { font-size: 18px; font-weight: 700; }
        .np-artist { color: var(--text2); margin-top: 4px; }
        .np-controls { display: flex; gap: 8px; margin-top: 12px; }
        .ctrl-btn {
            padding: 8px 16px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface2);
            color: var(--text); cursor: pointer; font-size: 14px; transition: all 0.2s; font-family: inherit;
        }
        .ctrl-btn:hover { background: var(--primary); border-color: var(--primary); }
        .ctrl-btn.danger:hover { background: var(--danger); border-color: var(--danger); }

        .queue-list { margin-top: 20px; }
        .queue-item {
            display: flex; justify-content: space-between; padding: 10px 14px;
            border-radius: 10px; transition: background 0.2s;
        }
        .queue-item:hover { background: var(--surface2); }
        .queue-pos { color: var(--text2); font-size: 13px; min-width: 30px; }
        .queue-title { flex: 1; font-size: 14px; }
        .queue-duration { color: var(--text2); font-size: 13px; }

        .stats-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
        .stat-mini { text-align: center; padding: 16px; background: var(--surface2); border-radius: 12px; }
        .stat-mini-val { font-size: 24px; font-weight: 800; color: var(--primary2); }
        .stat-mini-label { color: var(--text2); font-size: 11px; text-transform: uppercase; letter-spacing: 1px; margin-top: 4px; }

        .empty-state { text-align: center; padding: 48px; color: var(--text2); font-size: 16px; }

        .top-list { }
        .top-item { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--border); }
        .top-item:last-child { border-bottom: none; }
        .top-rank { font-size: 16px; font-weight: 800; color: var(--primary2); min-width: 30px; }
        .top-name { flex: 1; font-size: 14px; }
        .top-count { color: var(--text2); font-size: 13px; }

        footer { text-align: center; padding: 40px 0; color: var(--text2); font-size: 13px; }
        footer a { color: var(--primary2); text-decoration: none; }
    </style>
</head>
<body>
    <div class="bg-pattern"></div>
    <div class="container">
        <a class="back-link" href="/">← Back to Dashboard</a>

        <div class="guild-header">
            ${icon ? `<img src="${icon}" alt="${guild.name}">` : `<div style="width:80px;height:80px;border-radius:20px;background:var(--surface2);display:flex;align-items:center;justify-content:center;font-size:32px;font-weight:700;">${guild.name.charAt(0)}</div>`}
            <div class="guild-header-info">
                <h1>${guild.name}</h1>
                <p>👥 ${guild.memberCount.toLocaleString()} members • Prefix: <code>${config.prefix}</code></p>
            </div>
        </div>

        <!-- Player -->
        <div class="section player-section">
            <h2>🎵 Now Playing</h2>
            ${playerHTML}
        </div>

        <!-- Settings -->
        <div class="section">
            <h2>⚙️ Settings</h2>
            <div class="settings-grid">
                <div class="setting-item"><span class="setting-label">Prefix</span><span class="setting-value">${config.prefix}</span></div>
                <div class="setting-item"><span class="setting-label">Default Volume</span><span class="setting-value">${settings.default_volume}%</span></div>
                <div class="setting-item"><span class="setting-label">Max Queue/User</span><span class="setting-value">${settings.max_queue_per_user}</span></div>
                <div class="setting-item"><span class="setting-label">Explicit Content</span><span class="setting-value">${settings.allow_explicit ? '✅' : '❌'}</span></div>
                <div class="setting-item"><span class="setting-label">Announce Songs</span><span class="setting-value">${settings.announce_songs ? '✅' : '❌'}</span></div>
                <div class="setting-item"><span class="setting-label">Vote Skip %</span><span class="setting-value">${Math.round((settings.vote_skip_threshold || 0.5) * 100)}%</span></div>
                <div class="setting-item"><span class="setting-label">Auto Disconnect</span><span class="setting-value">${settings.auto_disconnect ? '✅' : '❌'}</span></div>
                <div class="setting-item"><span class="setting-label">24/7 Mode</span><span class="setting-value">${settings.twentyfour_seven ? '✅' : '❌'}</span></div>
            </div>
        </div>

        <!-- Stats -->
        <div class="section">
            <h2>📊 Stats</h2>
            <div class="stats-grid">
                <div class="stat-mini">
                    <div class="stat-mini-val">${stats.total || 0}</div>
                    <div class="stat-mini-label">Tracks Played</div>
                </div>
                <div class="stat-mini">
                    <div class="stat-mini-val">${stats.topUsers?.length || 0}</div>
                    <div class="stat-mini-label">Active Listeners</div>
                </div>
                <div class="stat-mini">
                    <div class="stat-mini-val">${stats.topSongs?.length || 0}</div>
                    <div class="stat-mini-label">Unique Songs</div>
                </div>
            </div>

            ${stats.topSongs?.length > 0 ? `
            <h3 style="margin-top:24px;margin-bottom:12px;font-size:15px;font-weight:600;">🏆 Top Songs</h3>
            <div class="top-list">
                ${stats.topSongs.slice(0, 5).map((s, i) => `
                    <div class="top-item">
                        <span class="top-rank">#${i + 1}</span>
                        <span class="top-name">${s.track_title} — ${s.track_author || 'Unknown'}</span>
                        <span class="top-count">${s.count} plays</span>
                    </div>
                `).join('')}
            </div>` : ''}
        </div>

        <footer>
            <p>RaiX Music v2.0.0 — <a href="https://discord.gg/5tUh6aktZw">Discord</a></p>
            <p style="margin-top:6px">© RaiX Development™ 2026</p>
        </footer>
    </div>

    <script>
        // Player controls via API
        document.querySelectorAll('[data-action]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const action = btn.dataset.action;
                const guildId = '${guild.id}';
                try {
                    await fetch('/api/guilds/' + guildId + '/player/' + action + '?secret=${this.secret}', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                    });
                    setTimeout(() => location.reload(), 500);
                } catch (err) { console.error(err); }
            });
        });
    </script>
</body>
</html>`;
    }

    _renderPlayerSection(player) {
        if (!player.current) return '<div class="empty-state">Queue empty — nothing playing</div>';

        const track = player.current;
        const pos = this._formatDuration(player.position);
        const dur = this._formatDuration(track.duration);
        const thumb = track.thumbnail || '';

        let queueHTML = '';
        if (player.queue.length > 0) {
            queueHTML = `
            <div class="queue-list">
                <h3 style="font-size:15px;font-weight:600;margin-bottom:12px;">📋 Queue (${player.queue.length})</h3>
                ${player.queue.slice(0, 10).map((t, i) => `
                    <div class="queue-item">
                        <span class="queue-pos">${i + 1}.</span>
                        <span class="queue-title">${t.title}</span>
                        <span class="queue-duration">${this._formatDuration(t.duration)}</span>
                    </div>
                `).join('')}
                ${player.queue.length > 10 ? `<p style="color:var(--text2);padding:10px;font-size:13px;">...and ${player.queue.length - 10} more</p>` : ''}
            </div>`;
        }

        return `
        <div class="now-playing">
            ${thumb ? `<img class="np-thumb" src="${thumb}" alt="Thumbnail">` : '<div class="np-thumb" style="display:flex;align-items:center;justify-content:center;font-size:32px;">🎵</div>'}
            <div class="np-info">
                <div class="np-title">${track.title}</div>
                <div class="np-artist">🎤 ${track.author}</div>
                <div style="color:var(--text2);font-size:13px;margin-top:4px;">
                    ⏱️ ${pos} / ${dur} • 🔊 ${player.volume}% • ${player.paused ? '⏸️ Paused' : '▶️ Playing'}
                    • Loop: ${player.loop === 'off' ? 'Off' : player.loop === 'track' ? '🔂 Track' : '🔁 Queue'}
                </div>
                <div class="np-controls">
                    <button class="ctrl-btn" data-action="pause">⏸️</button>
                    <button class="ctrl-btn" data-action="resume">▶️</button>
                    <button class="ctrl-btn" data-action="skip">⏭️</button>
                    <button class="ctrl-btn" data-action="shuffle">🔀</button>
                    <button class="ctrl-btn" data-action="loop">🔁</button>
                    <button class="ctrl-btn danger" data-action="stop">⏹️</button>
                </div>
            </div>
        </div>
        ${queueHTML}`;
    }

    _formatDuration(ms) {
        if (!ms || ms < 0) return '0:00';
        const s = Math.floor(ms / 1000);
        const m = Math.floor(s / 60);
        const h = Math.floor(m / 60);
        if (h > 0) return `${h}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
        return `${m}:${String(s % 60).padStart(2, '0')}`;
    }

    _formatUptime(ms) {
        if (!ms) return '0m';
        const d = Math.floor(ms / 86400000);
        const h = Math.floor((ms % 86400000) / 3600000);
        const m = Math.floor((ms % 3600000) / 60000);
        if (d > 0) return `${d}d ${h}h`;
        if (h > 0) return `${h}h ${m}m`;
        return `${m}m`;
    }
}

module.exports = { Dashboard };
