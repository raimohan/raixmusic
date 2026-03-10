/**
 * Mnyelle Music — Audio Filter Commands (Lavalink Filters)
 * bassboost, nightcore, 8d, vaporwave, karaoke, speed, pitch, earrape, filter, clearfilter
 */

const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getPlayer } = require('../player/PlayerManager');
const { successEmbed, errorEmbed, Colors } = require('../utils/helpers');

// ═══════════ Lavalink Filter Presets ═══════════
const FILTER_PRESETS = {
    bassboost: {
        description: '🔊 Heavy bass enhancement',
        data: {
            equalizer: [
                { band: 0, gain: 0.6 }, { band: 1, gain: 0.67 }, { band: 2, gain: 0.67 },
                { band: 3, gain: 0.4 }, { band: 4, gain: -0.5 }, { band: 5, gain: 0.15 },
                { band: 6, gain: -0.45 }, { band: 7, gain: 0.23 }, { band: 8, gain: 0.35 },
                { band: 9, gain: 0.45 }, { band: 10, gain: 0.55 }, { band: 11, gain: 0.6 },
                { band: 12, gain: 0.55 }, { band: 13, gain: 0 },
            ],
        },
    },
    nightcore: {
        description: '🌙 Nightcore — faster & higher pitch',
        data: {
            timescale: { speed: 1.25, pitch: 1.25, rate: 1.0 },
        },
    },
    '8d': {
        description: '🎧 8D audio — rotating surround sound',
        data: {
            rotation: { rotationHz: 0.2 },
        },
    },
    vaporwave: {
        description: '🌊 Vaporwave — slow & deep',
        data: {
            timescale: { speed: 0.85, pitch: 0.85, rate: 1.0 },
            tremolo: { frequency: 14.0, depth: 0.3 },
        },
    },
    karaoke: {
        description: '🎤 Karaoke — reduces vocals',
        data: {
            karaoke: { level: 1.0, monoLevel: 1.0, filterBand: 220.0, filterWidth: 100.0 },
        },
    },
    earrape: {
        description: '💀 Earrape — extremely loud (caution!)',
        data: {
            equalizer: [
                { band: 0, gain: 1.0 }, { band: 1, gain: 1.0 }, { band: 2, gain: 1.0 },
                { band: 3, gain: 1.0 }, { band: 4, gain: 1.0 }, { band: 5, gain: 1.0 },
                { band: 6, gain: 1.0 }, { band: 7, gain: 1.0 }, { band: 8, gain: 1.0 },
                { band: 9, gain: 1.0 }, { band: 10, gain: 1.0 }, { band: 11, gain: 1.0 },
                { band: 12, gain: 1.0 }, { band: 13, gain: 1.0 },
            ],
        },
    },
};

function getPlayerOrError(client, ctx) {
    const player = getPlayer(client, ctx.guild);
    if (!player?.current) {
        ctx.reply({ embeds: [errorEmbed('Nothing is playing.')], ephemeral: true });
        return null;
    }
    return player;
}

// ═══════════ FILTER COMMAND ═══════════
const filterCommand = {
    name: 'filter',
    aliases: ['fx', 'effect'],
    description: 'Apply an audio filter preset.',
    usage: 'filter <preset>',
    category: 'Filters',
    cooldown: 5,
    slash: new SlashCommandBuilder()
        .setName('filter')
        .setDescription('Apply an audio filter preset')
        .addStringOption(opt =>
            opt.setName('preset').setDescription('Filter preset')
                .setRequired(false)
                .addChoices(
                    { name: 'Bassboost', value: 'bassboost' },
                    { name: 'Nightcore', value: 'nightcore' },
                    { name: '8D Audio', value: '8d' },
                    { name: 'Vaporwave', value: 'vaporwave' },
                    { name: 'Karaoke', value: 'karaoke' },
                    { name: 'Earrape', value: 'earrape' },
                )),

    async execute({ client, message, args }) {
        const player = getPlayerOrError(client, message);
        if (!player) return;

        const preset = args[0]?.toLowerCase();
        if (!preset) {
            const active = player._activeFilters || [];
            const embed = new EmbedBuilder()
                .setTitle('🎛️ Available Filters')
                .setDescription(Object.entries(FILTER_PRESETS).map(([n, p]) => `\`${n}\` — ${p.description}`).join('\n'))
                .addFields({ name: 'Active', value: active.length > 0 ? active.join(', ') : 'None' })
                .setColor(Colors.PRIMARY)
                .setFooter({ text: 'Use >filter <name> | >clearfilter to remove all' });
            return message.reply({ embeds: [embed] });
        }

        if (!FILTER_PRESETS[preset])
            return message.reply({ embeds: [errorEmbed(`Unknown filter: \`${preset}\`. Use \`>filter\` to see options.`)] });

        await applyFilterPreset(player, preset);
        message.reply({ embeds: [successEmbed(`${FILTER_PRESETS[preset].description} — **Applied!**`)] });
    },

    async slashExecute({ client, interaction }) {
        const player = getPlayerOrError(client, interaction);
        if (!player) return;

        const preset = interaction.options.getString('preset');
        if (!preset) {
            const active = player._activeFilters || [];
            const embed = new EmbedBuilder()
                .setTitle('🎛️ Available Filters')
                .setDescription(Object.entries(FILTER_PRESETS).map(([n, p]) => `\`${n}\` — ${p.description}`).join('\n'))
                .addFields({ name: 'Active', value: active.length > 0 ? active.join(', ') : 'None' })
                .setColor(Colors.PRIMARY);
            return interaction.reply({ embeds: [embed] });
        }

        await applyFilterPreset(player, preset);
        interaction.reply({ embeds: [successEmbed(`${FILTER_PRESETS[preset].description} — **Applied!**`)] });
    },
};

async function applyFilterPreset(player, presetName) {
    if (!player._activeFilters) player._activeFilters = [];
    if (!player._currentFilters) player._currentFilters = {};

    // Toggle: if already active, remove it
    const idx = player._activeFilters.indexOf(presetName);
    if (idx >= 0) {
        player._activeFilters.splice(idx, 1);
    } else {
        player._activeFilters.push(presetName);
    }

    // Rebuild combined filter object from all active presets
    const combined = {};
    for (const name of player._activeFilters) {
        const preset = FILTER_PRESETS[name];
        if (!preset) continue;
        for (const [key, value] of Object.entries(preset.data)) {
            combined[key] = value;
        }
    }

    player._currentFilters = combined;
    await player.setFilter(combined);
}

// ═══════════ CLEAR FILTER ═══════════
const clearFilterCommand = {
    name: 'clearfilter',
    aliases: ['resetfilter', 'nofilter', 'cf'],
    description: 'Remove all active audio filters.',
    usage: 'clearfilter',
    category: 'Filters',
    cooldown: 3,
    slash: new SlashCommandBuilder().setName('clearfilter').setDescription('Remove all audio filters'),

    async execute({ client, message }) {
        const player = getPlayerOrError(client, message); if (!player) return;
        player._activeFilters = [];
        player._currentFilters = {};
        await player.clearFilters();
        message.reply({ embeds: [successEmbed('✅ All filters removed.')] });
    },

    async slashExecute({ client, interaction }) {
        const player = getPlayerOrError(client, interaction); if (!player) return;
        player._activeFilters = [];
        player._currentFilters = {};
        await player.clearFilters();
        interaction.reply({ embeds: [successEmbed('✅ All filters removed.')] });
    },
};

// ═══════════ Quick toggle commands ═══════════
function createToggleCommand(name, aliases, description, preset) {
    return {
        name, aliases, description, usage: name, category: 'Filters', cooldown: 5,
        async execute({ client, message }) {
            const player = getPlayerOrError(client, message); if (!player) return;
            if (!player._activeFilters) player._activeFilters = [];
            const wasActive = player._activeFilters.includes(preset);
            await applyFilterPreset(player, preset);
            message.reply({ embeds: [successEmbed(`${FILTER_PRESETS[preset].description.split('—')[0].trim()} **${wasActive ? 'disabled' : 'enabled'}**.`)] });
        },
    };
}

const bassboostCommand = createToggleCommand('bassboost', ['bass', 'bb'], 'Toggle bass boost.', 'bassboost');
const nightcoreCommand = createToggleCommand('nightcore', ['nc'], 'Toggle nightcore.', 'nightcore');
const eightDCommand = createToggleCommand('8d', ['eightd'], 'Toggle 8D audio.', '8d');
const vaporwaveCommand = createToggleCommand('vaporwave', ['vapor', 'vw'], 'Toggle vaporwave.', 'vaporwave');
const karaokeCommand = createToggleCommand('karaoke', [], 'Toggle karaoke.', 'karaoke');

// ═══════════ SPEED ═══════════
const speedCommand = {
    name: 'speed', aliases: [], description: 'Set speed (0.5-2.0).', usage: 'speed <rate>', category: 'Filters', cooldown: 5,
    slash: new SlashCommandBuilder().setName('speed').setDescription('Set playback speed')
        .addNumberOption(o => o.setName('rate').setDescription('Speed (0.5-2.0)').setRequired(true).setMinValue(0.5).setMaxValue(2.0)),

    async execute({ client, message, args }) {
        const player = getPlayerOrError(client, message); if (!player) return;
        const rate = parseFloat(args[0]);
        if (isNaN(rate) || rate < 0.5 || rate > 2.0) return message.reply({ embeds: [errorEmbed('Speed: 0.5-2.0.')] });

        if (!player._currentFilters) player._currentFilters = {};
        player._currentFilters.timescale = { ...(player._currentFilters.timescale || {}), speed: rate };
        await player.setFilter(player._currentFilters);
        message.reply({ embeds: [successEmbed(`⚡ Speed set to **${rate}x**.`)] });
    },

    async slashExecute({ client, interaction }) {
        const player = getPlayerOrError(client, interaction); if (!player) return;
        const rate = interaction.options.getNumber('rate');
        if (!player._currentFilters) player._currentFilters = {};
        player._currentFilters.timescale = { ...(player._currentFilters.timescale || {}), speed: rate };
        await player.setFilter(player._currentFilters);
        interaction.reply({ embeds: [successEmbed(`⚡ Speed set to **${rate}x**.`)] });
    },
};

// ═══════════ PITCH ═══════════
const pitchCommand = {
    name: 'pitch', aliases: [], description: 'Set pitch (0.5-2.0).', usage: 'pitch <level>', category: 'Filters', cooldown: 5,
    slash: new SlashCommandBuilder().setName('pitch').setDescription('Set audio pitch')
        .addNumberOption(o => o.setName('level').setDescription('Pitch (0.5-2.0)').setRequired(true).setMinValue(0.5).setMaxValue(2.0)),

    async execute({ client, message, args }) {
        const player = getPlayerOrError(client, message); if (!player) return;
        const lvl = parseFloat(args[0]);
        if (isNaN(lvl) || lvl < 0.5 || lvl > 2.0) return message.reply({ embeds: [errorEmbed('Pitch: 0.5-2.0.')] });

        if (!player._currentFilters) player._currentFilters = {};
        player._currentFilters.timescale = { ...(player._currentFilters.timescale || {}), pitch: lvl };
        await player.setFilter(player._currentFilters);
        message.reply({ embeds: [successEmbed(`🎵 Pitch set to **${lvl}**.`)] });
    },

    async slashExecute({ client, interaction }) {
        const player = getPlayerOrError(client, interaction); if (!player) return;
        const lvl = interaction.options.getNumber('level');
        if (!player._currentFilters) player._currentFilters = {};
        player._currentFilters.timescale = { ...(player._currentFilters.timescale || {}), pitch: lvl };
        await player.setFilter(player._currentFilters);
        interaction.reply({ embeds: [successEmbed(`🎵 Pitch set to **${lvl}**.`)] });
    },
};

module.exports = [
    filterCommand, clearFilterCommand, bassboostCommand, nightcoreCommand,
    eightDCommand, vaporwaveCommand, karaokeCommand, speedCommand, pitchCommand,
];
