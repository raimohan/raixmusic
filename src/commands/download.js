/**
 * RaiX Music — Download Commands
 * Download songs as MP3 via yt-dlp
 */

const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { successEmbed, errorEmbed, Colors, formatDuration } = require('../utils/helpers');
const { loadConfig } = require('../utils/config');

const COOKIE_FILE = path.join(__dirname, '..', '..', 'youtube.txt');

async function downloadWithYtdlp(query, quality = 320) {
    return new Promise((resolve, reject) => {
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'raix-dl-'));
        const outputTemplate = path.join(tempDir, '%(title)s.%(ext)s');

        const args = [
            '--no-warnings',
            '-x',
            '--audio-format', 'mp3',
            '--audio-quality', '0',
            '--embed-thumbnail',
            '--add-metadata',
            '--no-playlist',
            '-o', outputTemplate,
            '--print', 'after_move:filepath',
            '--print', '%(title)s',
            '--print', '%(uploader)s',
            '--print', '%(duration)s',
        ];

        if (fs.existsSync(COOKIE_FILE)) {
            args.push('--cookies', COOKIE_FILE);
        }

        // Max duration check
        const config = loadConfig();
        const maxDuration = config.DOWNLOAD?.MAX_DURATION || 600;
        args.push('--match-filter', `duration<=${maxDuration}`);

        args.push(query);

        const ytdlp = spawn('yt-dlp', args, {
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe'],
        });

        let stdout = '';
        let stderr = '';

        ytdlp.stdout.on('data', (data) => { stdout += data.toString(); });
        ytdlp.stderr.on('data', (data) => { stderr += data.toString(); });

        ytdlp.on('close', (code) => {
            if (code !== 0) {
                // Clean up
                try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { }
                reject(new Error(stderr.trim() || 'Download failed'));
                return;
            }

            const lines = stdout.trim().split('\n');
            const filepath = lines[0];
            const title = lines[1] || 'Unknown';
            const uploader = lines[2] || 'Unknown';
            const duration = parseInt(lines[3]) || 0;

            resolve({
                filepath,
                tempDir,
                title,
                uploader,
                duration: duration * 1000,
            });
        });

        ytdlp.on('error', (err) => {
            try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { }
            reject(err);
        });

        // Timeout: 60 seconds
        setTimeout(() => {
            ytdlp.kill();
            try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { }
            reject(new Error('Download timed out'));
        }, 60000);
    });
}

// ═══════════ DOWNLOAD COMMAND ═══════════
const downloadCommand = {
    name: 'download',
    aliases: ['dl'],
    description: 'Download a song as MP3.',
    usage: 'download <query/url>',
    category: 'Download',
    cooldown: 15,
    slash: new SlashCommandBuilder()
        .setName('download')
        .setDescription('Download a song as MP3')
        .addStringOption(opt => opt.setName('query').setDescription('Song name or URL').setRequired(true)),

    async execute({ client, message, args }) {
        const query = args.join(' ');
        if (!query) return message.reply({ embeds: [errorEmbed('Please provide a song name or URL.')] });
        await handleDownload(client, message, query);
    },

    async slashExecute({ client, interaction }) {
        const query = interaction.options.getString('query');
        await interaction.deferReply();
        await handleDownload(client, interaction, query, true);
    },
};

async function handleDownload(client, ctx, query, isSlash = false) {
    const reply = isSlash ? (c) => ctx.editReply(c) : null;
    let loading;

    if (!isSlash) {
        loading = await ctx.reply({ embeds: [{ description: '📥 Downloading...', color: Colors.DARK }] });
    }

    const editReply = isSlash ? reply : (c) => loading.edit(c);

    try {
        // If not a URL, prepend ytsearch
        let searchQuery = query;
        if (!/^https?:\/\//.test(query)) {
            searchQuery = `ytsearch:${query}`;
        }

        const result = await downloadWithYtdlp(searchQuery);

        // Check file size (Discord limit: 25MB for non-boosted servers)
        const stats = fs.statSync(result.filepath);
        if (stats.size > 25 * 1024 * 1024) {
            fs.rmSync(result.tempDir, { recursive: true, force: true });
            return editReply({ embeds: [errorEmbed('File too large to upload (>25MB). Try a shorter song.')] });
        }

        const attachment = new AttachmentBuilder(result.filepath, {
            name: `${result.title.replace(/[^\w\s-]/g, '').slice(0, 50)}.mp3`,
        });

        const embed = new EmbedBuilder()
            .setTitle('📥 Download Complete')
            .setDescription(`**${result.title}**`)
            .addFields(
                { name: '🎤 Artist', value: result.uploader, inline: true },
                { name: '⏱️ Duration', value: formatDuration(result.duration), inline: true },
                { name: '📦 Size', value: `${(stats.size / (1024 * 1024)).toFixed(1)} MB`, inline: true },
            )
            .setColor(Colors.PRIMARY)
            .setFooter({ text: `Requested by ${(ctx.author || ctx.user).displayName} | RaiX Music` });

        await editReply({ embeds: [embed], files: [attachment] });

        // Cleanup
        try { fs.rmSync(result.tempDir, { recursive: true, force: true }); } catch { }

    } catch (err) {
        editReply({ embeds: [errorEmbed(`Download failed: ${err.message?.slice(0, 200)}`)] });
    }
}

// ═══════════ DOWNLOAD DM COMMAND ═══════════
const downloadDmCommand = {
    name: 'downloaddm',
    aliases: ['dldm'],
    description: 'Download a song and send it via DM.',
    usage: 'downloaddm <query/url>',
    category: 'Download',
    cooldown: 15,

    async execute({ client, message, args }) {
        const query = args.join(' ');
        if (!query) return message.reply({ embeds: [errorEmbed('Please provide a song name or URL.')] });

        const loading = await message.reply({ embeds: [{ description: '📥 Downloading & sending to DM...', color: Colors.DARK }] });

        try {
            let searchQuery = query;
            if (!/^https?:\/\//.test(query)) {
                searchQuery = `ytsearch:${query}`;
            }

            const result = await downloadWithYtdlp(searchQuery);
            const stats = fs.statSync(result.filepath);

            if (stats.size > 25 * 1024 * 1024) {
                fs.rmSync(result.tempDir, { recursive: true, force: true });
                return loading.edit({ embeds: [errorEmbed('File too large (>25MB).')] });
            }

            const attachment = new AttachmentBuilder(result.filepath, {
                name: `${result.title.replace(/[^\w\s-]/g, '').slice(0, 50)}.mp3`,
            });

            const embed = new EmbedBuilder()
                .setTitle('📥 Your Download')
                .setDescription(`**${result.title}** — ${result.uploader}`)
                .setColor(Colors.PRIMARY)
                .setFooter({ text: 'RaiX Music' });

            await message.author.send({ embeds: [embed], files: [attachment] });
            await loading.edit({ embeds: [successEmbed('📬 Sent the download to your DMs!')] });

            try { fs.rmSync(result.tempDir, { recursive: true, force: true }); } catch { }

        } catch (err) {
            loading.edit({ embeds: [errorEmbed(`Failed: ${err.message?.slice(0, 200)}`)] });
        }
    },
};

module.exports = [
    downloadCommand,
    downloadDmCommand,
];
