/**
 * Mnyelle Music — Helper Utilities
 */

const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { getServerSettings } = require('./database');
const E = require('./emojis');

// ═══════════ Embed Helpers ═══════════
const Colors = {
    PRIMARY: 0x1DB954,
    ERROR: 0xFF0000,
    WARNING: 0xFFA500,
    DARK: 0x000000,
    INFO: 0x5865F2,
};

function successEmbed(description) {
    return new EmbedBuilder().setDescription(description).setColor(Colors.PRIMARY);
}

function errorEmbed(description) {
    return new EmbedBuilder().setDescription(`${E.WARNING} ${description}`).setColor(Colors.ERROR);
}

function infoEmbed(description) {
    return new EmbedBuilder().setDescription(description).setColor(Colors.DARK);
}

// ═══════════ Permission Checks ═══════════

/**
 * Check if user has DJ role or is admin
 */
function hasDJPermission(member, settings) {
    if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
    if (!settings.dj_role_id) return true; // No DJ role set = everyone can use
    return member.roles.cache.has(settings.dj_role_id);
}

/**
 * Check if command is in correct request channel
 */
function isRequestChannel(channel, settings) {
    if (!settings.request_channel_id) return true;
    return channel.id === settings.request_channel_id;
}

// ═══════════ Format Helpers ═══════════

function formatDuration(ms) {
    if (!ms || ms < 0) return '0:00';
    const seconds = Math.floor(ms / 1000);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

function createProgressBar(current, total, length = 15) {
    if (!total) return '▬'.repeat(length);
    const progress = Math.round((current / total) * length);
    const filled = '▰'.repeat(Math.min(progress, length));
    const empty = '▱'.repeat(Math.max(length - progress, 0));
    return filled + empty;
}

function truncate(str, max = 50) {
    if (!str) return '';
    return str.length > max ? str.slice(0, max - 3) + '...' : str;
}

/**
 * Parse time string like "1:30" or "90" to milliseconds
 */
function parseTimeToMs(timeStr) {
    const parts = timeStr.split(':').map(Number);
    if (parts.some(isNaN)) return null;

    if (parts.length === 3) {
        return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
    } else if (parts.length === 2) {
        return (parts[0] * 60 + parts[1]) * 1000;
    } else if (parts.length === 1) {
        return parts[0] * 1000;
    }
    return null;
}

// ═══════════ Cooldown Check ═══════════
const cooldownMap = new Map();

function checkCooldown(userId, command, seconds) {
    const key = `${userId}-${command}`;
    const now = Date.now();
    const expiry = cooldownMap.get(key);

    if (expiry && now < expiry) {
        const remaining = ((expiry - now) / 1000).toFixed(1);
        return remaining;
    }

    cooldownMap.set(key, now + seconds * 1000);
    return null;
}

module.exports = {
    Colors,
    successEmbed,
    errorEmbed,
    infoEmbed,
    hasDJPermission,
    isRequestChannel,
    formatDuration,
    createProgressBar,
    truncate,
    parseTimeToMs,
    checkCooldown,
};
