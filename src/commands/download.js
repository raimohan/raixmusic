/**
 * Mnyelle Music — Download Commands
 * Download songs as MP3 via yt-dlp
 * - Both /download and /downloaddm send to DM
 * - Uses safe UUID filenames + --write-info-json for metadata
 * - Auto-deletes messages after 5 minutes
 * - Includes thank-you note with original song title
 */

const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { successEmbed, errorEmbed, Colors, formatDuration } = require('../utils/helpers');
const { loadConfig } = require('../utils/config');
const E = require('../utils/emojis');

const COOKIE_FILE = path.join(__dirname, '..', '..', 'youtube.txt');

// Auto-delete timeout (5 minutes)
const AUTO_DELETE_MS = 5 * 60 * 1000;

/**
 * Download audio with yt-dlp.
 * Uses UUID-based filenames (no special char crashes) and
 * --write-info-json for reliable metadata (no stdout parsing).
 */
async function downloadWithYtdlp(query, quality = 128) {
    return new Promise((resolve, reject) => {
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'raix-dl-'));
        const safeId = crypto.randomUUID();
        const outputTemplate = path.join(tempDir, `${safeId}.%(ext)s`);

        const args = [
            '--no-warnings',
            '--no-playlist',
            '--no-simulate',
            '-x',                      // Extract audio only
            '--audio-format', 'mp3',   // Convert to mp3
            '--audio-quality', '5',    // Good quality (~128kbps, keeps files small)
            '--add-metadata',
            '-o', outputTemplate,
            '--write-info-json',       // Save metadata as .info.json file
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

        let stderr = '';
        ytdlp.stderr.on('data', (data) => { stderr += data.toString(); });

        ytdlp.on('close', (code) => {
            if (code !== 0) {
                try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { }
                reject(new Error(stderr.trim().slice(0, 300) || 'Download failed'));
                return;
            }

            // ── Read metadata from the .info.json file ──
            let title = 'Unknown', uploader = 'Unknown', duration = 0, url = '', thumbnail = '';
            try {
                const allFiles = fs.readdirSync(tempDir);
                const jsonFile = allFiles.find(f => f.endsWith('.info.json'));
                if (jsonFile) {
                    const info = JSON.parse(fs.readFileSync(path.join(tempDir, jsonFile), 'utf8'));
                    title = info.title || info.fulltitle || 'Unknown';
                    uploader = info.uploader || info.channel || info.artist || 'Unknown';
                    duration = (info.duration || 0) * 1000;
                    url = info.webpage_url || info.original_url || '';
                    thumbnail = info.thumbnail || '';
                }
            } catch { }

            // ── Find the actual audio file (anything that's NOT .json) ──
            const allFiles = fs.readdirSync(tempDir);
            const audioFile = allFiles.find(f => !f.endsWith('.json') && !f.endsWith('.info.json'));

            if (!audioFile) {
                try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { }
                reject(new Error(
                    'Download completed but no audio file was produced.\n' +
                    'Make sure **ffmpeg** is installed and accessible in your PATH.'
                ));
                return;
            }

            resolve({
                filepath: path.join(tempDir, audioFile),
                tempDir,
                title,
                uploader,
                url,
                thumbnail,
                duration,
                ext: path.extname(audioFile) || '.mp3',
            });
        });

        ytdlp.on('error', (err) => {
            try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { }
            reject(new Error(`Failed to start yt-dlp: ${err.message}`));
        });

        // Timeout: 90 seconds
        setTimeout(() => {
            try { ytdlp.kill('SIGKILL'); } catch { }
            try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { }
            reject(new Error('Download timed out (90s). Try a shorter song.'));
        }, 90000);
    });
}

/**
 * Get Discord's file upload limit based on guild premium tier.
 * Returns limit in bytes with 1MB headroom for request overhead.
 */
function getUploadLimit(guild) {
    if (!guild) return 24 * 1024 * 1024; // 24MB safe default for DMs
    switch (guild.premiumTier) {
        case 2: return 49 * 1024 * 1024;  // Boost Level 2 = 50MB
        case 3: return 99 * 1024 * 1024;  // Boost Level 3 = 100MB
        default: return 24 * 1024 * 1024; // No boost / Level 1 = 25MB (with 1MB headroom)
    }
}

/**
 * Compress an audio file with ffmpeg if it exceeds the size limit.
 * Re-encodes at 96kbps to reduce file size.
 */
function compressAudio(inputPath, tempDir) {
    return new Promise((resolve, reject) => {
        const compressedPath = path.join(tempDir, `compressed_${crypto.randomUUID()}.mp3`);
        const ffmpeg = spawn('ffmpeg', [
            '-i', inputPath,
            '-b:a', '96k',     // Lower bitrate for smaller file
            '-map', 'a',       // Audio only
            '-y',              // Overwrite
            compressedPath,
        ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });

        ffmpeg.on('close', (code) => {
            if (code !== 0) {
                reject(new Error('Compression failed'));
                return;
            }
            // Delete original, use compressed
            try { fs.unlinkSync(inputPath); } catch { }
            resolve(compressedPath);
        });

        ffmpeg.on('error', (err) => reject(err));

        setTimeout(() => {
            try { ffmpeg.kill('SIGKILL'); } catch { }
            reject(new Error('Compression timed out'));
        }, 60000);
    });
}

/**
 * Sanitize a title for use as a filename (remove chars illegal on Windows).
 */
function sanitizeFilename(name) {
    return name
        .replace(/[<>:"/\\|?*#\x00-\x1f]/g, '') // Remove illegal chars
        .replace(/\s+/g, ' ')                     // Collapse whitespace
        .trim()
        .slice(0, 80)
        || 'download';
}

/**
 * Auto-delete a message after the specified delay.
 * Silently fails if the message is already deleted.
 */
function autoDelete(message, delayMs = AUTO_DELETE_MS) {
    if (!message) return;
    setTimeout(async () => {
        try { await message.delete(); } catch { }
    }, delayMs);
}

// ═══════════ DOWNLOAD COMMAND ═══════════
const downloadCommand = {
    name: 'download',
    aliases: ['dl'],
    description: 'Download a song as MP3 and receive it in your DMs.',
    usage: 'download <query/url>',
    category: 'Download',
    cooldown: 15,
    slash: new SlashCommandBuilder()
        .setName('download')
        .setDescription('Download a song as MP3 (sent to your DMs)')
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

// ═══════════ DOWNLOAD DM COMMAND ═══════════
const downloadDmCommand = {
    name: 'downloaddm',
    aliases: ['dldm'],
    description: 'Download a song as MP3 and receive it in your DMs.',
    usage: 'downloaddm <query/url>',
    category: 'Download',
    cooldown: 15,

    async execute({ client, message, args }) {
        const query = args.join(' ');
        if (!query) return message.reply({ embeds: [errorEmbed('Please provide a song name or URL.')] });
        await handleDownload(client, message, query);
    },
};

/**
 * Core download handler:
 * 1. Downloads via yt-dlp with safe UUID filenames
 * 2. Reads metadata from .info.json (no stdout parsing)
 * 3. Sends the MP3 directly to the user's DMs with original title
 * 4. Includes a thank-you note
 * 5. Auto-deletes server & DM messages after 5 minutes
 */
async function handleDownload(client, ctx, query, isSlash = false) {
    const user = ctx.author || ctx.user;
    let loading;

    // Step 1: Show loading message in server
    const loadingEmbed = {
        description: `${E.LOADING} **Downloading your song...**\nThe MP3 will be sent to your DMs shortly!`,
        color: Colors.PRIMARY,
    };

    if (isSlash) {
        await ctx.editReply({ embeds: [loadingEmbed] });
    } else {
        loading = await ctx.reply({ embeds: [loadingEmbed] });
    }

    const editReply = isSlash
        ? (c) => ctx.editReply(c)
        : (c) => loading.edit(c);

    try {
        // Step 2: Search / resolve query
        let searchQuery = query;
        if (!/^https?:\/\//.test(query)) {
            searchQuery = `ytsearch:${query}`;
        }

        const result = await downloadWithYtdlp(searchQuery);

        // Step 3: Check file size against guild's upload limit
        const guild = ctx.guild || null;
        const uploadLimit = getUploadLimit(guild);
        let fileStat = fs.statSync(result.filepath);

        // If file is too large, auto-compress at lower bitrate
        if (fileStat.size > uploadLimit) {
            try {
                await editReply({
                    embeds: [{ description: `${E.LOADING} **File is large, compressing...**`, color: Colors.PRIMARY }],
                });
                result.filepath = await compressAudio(result.filepath, result.tempDir);
                fileStat = fs.statSync(result.filepath);
            } catch {
                // Compression failed, check if still too large
            }
        }

        // Final size check after compression attempt
        if (fileStat.size > uploadLimit) {
            const limitMB = Math.round(uploadLimit / (1024 * 1024));
            fs.rmSync(result.tempDir, { recursive: true, force: true });
            const errMsg = await editReply({
                embeds: [errorEmbed(`File is still too large after compression (>${limitMB}MB). Try a shorter song.`)],
            });
            autoDelete(isSlash ? null : (errMsg || loading));
            return;
        }

        // Step 4: Create attachment with the ORIGINAL song title (sanitized for filename)
        const safeName = sanitizeFilename(result.title);
        const ext = result.ext.startsWith('.') ? result.ext : `.${result.ext}`;
        const attachment = new AttachmentBuilder(result.filepath, {
            name: `${safeName}${ext}`,
        });

        // Step 5: Build the DM embed with thank-you note
        const sizeMB = (fileStat.size / (1024 * 1024)).toFixed(1);
        const dmEmbed = new EmbedBuilder()
            .setTitle(`${E.DOWNLOAD} ${result.title}`)
            .setDescription(
                `**Artist:** ${result.uploader}\n` +
                `**Duration:** ${formatDuration(result.duration)}\n` +
                `**Size:** ${sizeMB} MB\n` +
                `**Quality:** MP3 High Quality\n` +
                (result.url ? `**Source:** [Click Here](${result.url})\n` : '') +
                `\n━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
                `💖 **Thank you for using Mnyelle Music!**\n` +
                `We hope you enjoy this song.\n` +
                `\n⚠️ *This message will auto-delete in **5 minutes** to keep your DMs clean.*`
            )
            .setColor(Colors.PRIMARY)
            .setFooter({ text: 'Mnyelle Music' })
            .setTimestamp();

        if (result.thumbnail && result.thumbnail !== 'NA' && result.thumbnail.startsWith('http')) {
            dmEmbed.setThumbnail(result.thumbnail);
        }

        // Step 6: Try sending to DM first, fallback to server channel
        let sentViaDM = false;
        let dmMessage;
        let channelMessage;

        try {
            dmMessage = await user.send({ embeds: [dmEmbed], files: [attachment] });
            sentViaDM = true;
        } catch (dmErr) {
            // DM failed — could be DMs disabled, file issue, or API error
            // Fallback: send directly in the server channel
            sentViaDM = false;
        }

        if (sentViaDM) {
            // ── DM Success Path ──
            const serverEmbed = new EmbedBuilder()
                .setDescription(
                    `${E.SUCCESS} **Song sent to your DMs!** 📬\n\n` +
                    `**${result.title}** — ${result.uploader}\n` +
                    `${E.DURATION} ${formatDuration(result.duration)} • 📦 ${sizeMB} MB\n\n` +
                    `⚠️ *This message will auto-delete in **5 minutes**.*`
                )
                .setColor(Colors.PRIMARY)
                .setFooter({ text: `Downloaded by ${user.displayName} • Mnyelle Music` });

            const serverMsg = await editReply({ embeds: [serverEmbed] });

            // Auto-delete after 5 minutes
            autoDelete(isSlash ? null : (serverMsg || loading), AUTO_DELETE_MS);
            autoDelete(dmMessage, AUTO_DELETE_MS);
        } else {
            // ── DM Failed — Send in channel instead ──
            // Need a fresh attachment since the previous one may have been consumed
            const fallbackAttachment = new AttachmentBuilder(result.filepath, {
                name: `${safeName}${ext}`,
            });

            const channelEmbed = new EmbedBuilder()
                .setTitle(`${E.DOWNLOAD} ${result.title}`)
                .setDescription(
                    `**Artist:** ${result.uploader}\n` +
                    `**Duration:** ${formatDuration(result.duration)}\n` +
                    `**Size:** ${sizeMB} MB\n` +
                    `**Quality:** MP3 High Quality\n` +
                    (result.url ? `**Source:** [Click Here](${result.url})\n` : '') +
                    `\n━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
                    `💖 **Thank you for using Mnyelle Music!**\n` +
                    `\n⚠️ *Couldn't send via DM — here's your download in the channel!*\n` +
                    `⚠️ *This message will auto-delete in **5 minutes**.*`
                )
                .setColor(Colors.PRIMARY)
                .setFooter({ text: `Downloaded by ${user.displayName} • Mnyelle Music` })
                .setTimestamp();

            if (result.thumbnail && result.thumbnail !== 'NA' && result.thumbnail.startsWith('http')) {
                channelEmbed.setThumbnail(result.thumbnail);
            }

            // Update loading message
            await editReply({
                embeds: [{ description: `${E.SUCCESS} **Download complete!** Sending below...`, color: Colors.PRIMARY }],
            });

            // Send file in channel
            const channel = ctx.channel;
            channelMessage = await channel.send({
                content: `${user}`,
                embeds: [channelEmbed],
                files: [fallbackAttachment],
            });

            // Auto-delete both messages after 5 minutes
            autoDelete(isSlash ? null : loading, AUTO_DELETE_MS);
            autoDelete(channelMessage, AUTO_DELETE_MS);
        }

        // Step 7: Cleanup temp files immediately
        try { fs.rmSync(result.tempDir, { recursive: true, force: true }); } catch { }

    } catch (err) {
        const errMsg = await editReply({
            embeds: [errorEmbed(`Download failed: ${err.message?.slice(0, 300)}`)],
        });
        autoDelete(isSlash ? null : (errMsg || loading));
    }
}

module.exports = [
    downloadCommand,
    downloadDmCommand,
];
