/**
 * Mnyelle Music — SQLite Database (better-sqlite3)
 * Handles: server settings, playlists, stats, blacklists, guild configs
 */

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_DIR = path.join(__dirname, '..', '..', 'data');
const DB_PATH = path.join(DB_DIR, 'raix.db');

let db;

function getDb() {
    if (!db) {
        if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
        db = new Database(DB_PATH);
        db.pragma('journal_mode = WAL');
        db.pragma('foreign_keys = ON');
    }
    return db;
}

function initDatabase() {
    const d = getDb();

    // Guild config (prefix etc.)
    d.exec(`
        CREATE TABLE IF NOT EXISTS guild_config (
            guild_id TEXT PRIMARY KEY,
            prefix TEXT DEFAULT '>',
            updated_at INTEGER DEFAULT (strftime('%s','now'))
        )
    `);

    // Server settings
    d.exec(`
        CREATE TABLE IF NOT EXISTS server_settings (
            guild_id TEXT PRIMARY KEY,
            dj_role_id TEXT,
            request_channel_id TEXT,
            default_volume INTEGER DEFAULT 80,
            max_queue_per_user INTEGER DEFAULT 500,
            allow_explicit INTEGER DEFAULT 1,
            announce_songs INTEGER DEFAULT 1,
            vote_skip_threshold REAL DEFAULT 0.5,
            twentyfour_seven INTEGER DEFAULT 0,
            auto_disconnect INTEGER DEFAULT 1
        )
    `);

    // Playlists
    d.exec(`
        CREATE TABLE IF NOT EXISTS playlists (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            guild_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            name TEXT NOT NULL,
            tracks TEXT NOT NULL DEFAULT '[]',
            created_at INTEGER DEFAULT (strftime('%s','now')),
            UNIQUE(guild_id, user_id, name)
        )
    `);

    // Music stats
    d.exec(`
        CREATE TABLE IF NOT EXISTS music_stats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            guild_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            track_title TEXT NOT NULL,
            track_author TEXT,
            track_url TEXT,
            played_at INTEGER DEFAULT (strftime('%s','now'))
        )
    `);

    // Song blacklist
    d.exec(`
        CREATE TABLE IF NOT EXISTS blacklisted_songs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            guild_id TEXT NOT NULL,
            keyword TEXT NOT NULL
        )
    `);

    // Create indexes
    d.exec(`CREATE INDEX IF NOT EXISTS idx_stats_guild ON music_stats(guild_id)`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_stats_user ON music_stats(guild_id, user_id)`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_bl_guild ON blacklisted_songs(guild_id)`);
}

// ═══════════ Guild Config ═══════════
function getGuildConfig(guildId) {
    const d = getDb();
    let row = d.prepare('SELECT * FROM guild_config WHERE guild_id = ?').get(guildId);
    if (!row) {
        d.prepare('INSERT OR IGNORE INTO guild_config (guild_id) VALUES (?)').run(guildId);
        row = d.prepare('SELECT * FROM guild_config WHERE guild_id = ?').get(guildId);
    }
    return row;
}

function updateGuildConfig(guildId, data) {
    const d = getDb();
    const existing = getGuildConfig(guildId);
    if (existing) {
        const sets = Object.keys(data).map(k => `${k} = @${k}`).join(', ');
        d.prepare(`UPDATE guild_config SET ${sets}, updated_at = strftime('%s','now') WHERE guild_id = @guild_id`).run({ ...data, guild_id: guildId });
    }
}

function getPrefix(guildId) {
    const cfg = getGuildConfig(guildId);
    return cfg?.prefix || '>';
}

// ═══════════ Server Settings ═══════════
function getServerSettings(guildId) {
    const d = getDb();
    let row = d.prepare('SELECT * FROM server_settings WHERE guild_id = ?').get(guildId);
    if (!row) {
        d.prepare('INSERT OR IGNORE INTO server_settings (guild_id) VALUES (?)').run(guildId);
        row = d.prepare('SELECT * FROM server_settings WHERE guild_id = ?').get(guildId);
    }
    return row;
}

function updateServerSetting(guildId, key, value) {
    const d = getDb();
    getServerSettings(guildId); // ensure row exists
    d.prepare(`UPDATE server_settings SET ${key} = ? WHERE guild_id = ?`).run(value, guildId);
}

// ═══════════ Playlists ═══════════
function savePlaylist(guildId, userId, name, tracks) {
    const d = getDb();
    d.prepare(`
        INSERT INTO playlists (guild_id, user_id, name, tracks) VALUES (?, ?, ?, ?)
        ON CONFLICT(guild_id, user_id, name) DO UPDATE SET tracks = excluded.tracks
    `).run(guildId, userId, name, JSON.stringify(tracks));
}

function getPlaylist(guildId, userId, name) {
    const d = getDb();
    return d.prepare('SELECT * FROM playlists WHERE guild_id = ? AND user_id = ? AND name = ?').get(guildId, userId, name);
}

function getUserPlaylists(guildId, userId) {
    const d = getDb();
    return d.prepare('SELECT name, json_array_length(tracks) as track_count, created_at FROM playlists WHERE guild_id = ? AND user_id = ?').all(guildId, userId);
}

function deletePlaylist(guildId, userId, name) {
    const d = getDb();
    return d.prepare('DELETE FROM playlists WHERE guild_id = ? AND user_id = ? AND name = ?').run(guildId, userId, name);
}

// ═══════════ Music Stats ═══════════
function recordTrackPlay(guildId, userId, title, author, url) {
    const d = getDb();
    d.prepare('INSERT INTO music_stats (guild_id, user_id, track_title, track_author, track_url) VALUES (?, ?, ?, ?, ?)').run(guildId, userId, title, author || 'Unknown', url || '');
}

function getGuildStats(guildId) {
    const d = getDb();
    const total = d.prepare('SELECT COUNT(*) as count FROM music_stats WHERE guild_id = ?').get(guildId);
    const topSongs = d.prepare('SELECT track_title, track_author, COUNT(*) as count FROM music_stats WHERE guild_id = ? GROUP BY track_title ORDER BY count DESC LIMIT 5').all(guildId);
    const topUsers = d.prepare('SELECT user_id, COUNT(*) as count FROM music_stats WHERE guild_id = ? GROUP BY user_id ORDER BY count DESC LIMIT 5').all(guildId);
    return { total: total.count, topSongs, topUsers };
}

function getUserStats(guildId, userId) {
    const d = getDb();
    const total = d.prepare('SELECT COUNT(*) as count FROM music_stats WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
    const topSongs = d.prepare('SELECT track_title, track_author, COUNT(*) as count FROM music_stats WHERE guild_id = ? AND user_id = ? GROUP BY track_title ORDER BY count DESC LIMIT 5').all(guildId, userId);
    return { total: total.count, topSongs };
}

// ═══════════ Blacklist ═══════════
function getBlacklistedSongs(guildId) {
    const d = getDb();
    return d.prepare('SELECT keyword FROM blacklisted_songs WHERE guild_id = ?').all(guildId).map(r => r.keyword);
}

function addBlacklistKeyword(guildId, keyword) {
    const d = getDb();
    d.prepare('INSERT INTO blacklisted_songs (guild_id, keyword) VALUES (?, ?)').run(guildId, keyword.toLowerCase());
}

function removeBlacklistKeyword(guildId, keyword) {
    const d = getDb();
    d.prepare('DELETE FROM blacklisted_songs WHERE guild_id = ? AND keyword = ?').run(guildId, keyword.toLowerCase());
}

function clearBlacklist(guildId) {
    const d = getDb();
    d.prepare('DELETE FROM blacklisted_songs WHERE guild_id = ?').run(guildId);
}

// ═══════════ Listening History ═══════════
function getGuildHistory(guildId, limit = 50) {
    const d = getDb();
    return d.prepare(
        'SELECT track_title, track_author, track_url, user_id, played_at FROM music_stats WHERE guild_id = ? ORDER BY played_at DESC LIMIT ?'
    ).all(guildId, limit);
}

module.exports = {
    initDatabase,
    getDb,
    getGuildConfig,
    updateGuildConfig,
    getPrefix,
    getServerSettings,
    updateServerSetting,
    savePlaylist,
    getPlaylist,
    getUserPlaylists,
    deletePlaylist,
    recordTrackPlay,
    getGuildStats,
    getUserStats,
    getGuildHistory,
    getBlacklistedSongs,
    addBlacklistKeyword,
    removeBlacklistKeyword,
    clearBlacklist,
};
