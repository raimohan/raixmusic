/**
 * Mnyelle Music — Fun Commands
 * trivia, tts, help
 */

const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { successEmbed, errorEmbed, Colors, truncate } = require('../utils/helpers');
const { getServerSettings } = require('../utils/database');
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

// ═══════════ AI Helper ═══════════
async function askAI(prompt, systemPrompt = 'You are a helpful assistant.') {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) throw new Error('OpenRouter API key not configured.');

    const body = JSON.stringify({
        model: 'openrouter/auto',
        messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt },
        ],
        max_tokens: 1024,
        temperature: 0.7,
    });

    return new Promise((resolve, reject) => {
        const req = https.request({
            hostname: 'openrouter.ai',
            path: '/api/v1/chat/completions',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
        }, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                try {
                    const json = JSON.parse(data);
                    resolve(json.choices?.[0]?.message?.content || '');
                } catch {
                    reject(new Error('Failed to parse AI response'));
                }
            });
        });

        req.on('error', reject);
        req.write(body);
        req.end();

        setTimeout(() => { req.destroy(); reject(new Error('AI request timeout')); }, 15000);
    });
}

// ═══════════ TRIVIA COMMAND ═══════════
const triviaCommand = {
    name: 'trivia',
    aliases: ['musictrivia', 'quiz'],
    description: 'Start a music trivia game!',
    usage: 'trivia [genre]',
    category: 'Fun',
    cooldown: 30,
    slash: new SlashCommandBuilder()
        .setName('trivia')
        .setDescription('Start a music trivia game!')
        .addStringOption(opt => opt.setName('genre').setDescription('Music genre').setRequired(false)),

    async execute({ client, message, args }) {
        const genre = args.join(' ') || 'pop';
        await handleTrivia(client, message, genre);
    },

    async slashExecute({ client, interaction }) {
        const genre = interaction.options.getString('genre') || 'pop';
        await interaction.deferReply();
        await handleTrivia(client, interaction, genre, true);
    },
};

async function handleTrivia(client, ctx, genre, isSlash = false) {
    const reply = isSlash ? (c) => ctx.editReply(c) : (c) => ctx.reply(c);
    const guildId = ctx.guild.id;

    // Prevent multiple games
    if (client._triviaGames?.has(guildId)) {
        return reply({ embeds: [errorEmbed('A trivia game is already running!')] });
    }

    if (!client._triviaGames) client._triviaGames = new Map();
    client._triviaGames.set(guildId, true);

    try {
        const prompt = `Generate a music trivia question about ${genre} music. 
Return ONLY a JSON object with these keys:
- "question": the trivia question
- "answer": the correct answer (keep it short)
- "hint": a hint
- "options": array of 4 options (including the correct one)
Example: {"question": "Who sang 'Shape of You'?", "answer": "Ed Sheeran", "hint": "British singer-songwriter", "options": ["Ed Sheeran", "Justin Bieber", "Bruno Mars", "The Weeknd"]}`;

        const response = await askAI(prompt, 'You are a music trivia generator. Return ONLY valid JSON.');

        let data;
        try {
            const jsonStart = response.indexOf('{');
            const jsonEnd = response.lastIndexOf('}') + 1;
            data = JSON.parse(response.slice(jsonStart, jsonEnd));
        } catch {
            client._triviaGames.delete(guildId);
            return reply({ embeds: [errorEmbed("Couldn't generate trivia. Try again!")] });
        }

        const question = data.question || 'Unknown question';
        const answer = data.answer || 'Unknown';
        const hint = data.hint || 'No hint';
        const options = data.options || [answer];

        // Shuffle options
        for (let i = options.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [options[i], options[j]] = [options[j], options[i]];
        }

        const optionEmojis = ['🅰️', '🅱️', '🅲️', '🅳️'];
        const embed = new EmbedBuilder()
            .setTitle('🎮 Music Trivia!')
            .setDescription(`**${question}**`)
            .setColor(Colors.PRIMARY)
            .setFooter({ text: 'Type your answer in chat! You have 30 seconds. | Mnyelle Music' });

        for (let i = 0; i < options.length && i < 4; i++) {
            embed.addFields({ name: optionEmojis[i], value: options[i], inline: true });
        }
        embed.addFields({ name: '💡 Hint', value: `||${hint}||`, inline: false });

        await reply({ embeds: [embed] });

        // Wait for answer
        const channel = ctx.channel;
        const filter = (m) => !m.author.bot && m.guild?.id === guildId;

        try {
            const collected = await channel.awaitMessages({ filter, max: 1, time: 30000 });
            const msg = collected.first();

            if (msg && msg.content.toLowerCase().trim() === answer.toLowerCase().trim()) {
                await channel.send({
                    embeds: [new EmbedBuilder()
                        .setTitle('🎉 Correct!')
                        .setDescription(`**${msg.author.displayName}** got it right!\nAnswer: **${answer}**`)
                        .setColor(Colors.PRIMARY)],
                });
            } else {
                await channel.send({
                    embeds: [new EmbedBuilder()
                        .setTitle('❌ Wrong!')
                        .setDescription(`The correct answer was: **${answer}**`)
                        .setColor(0xFF0000)],
                });
            }
        } catch {
            await channel.send({
                embeds: [new EmbedBuilder()
                    .setTitle("⏰ Time's Up!")
                    .setDescription(`The correct answer was: **${answer}**`)
                    .setColor(0xFF0000)],
            });
        }
    } catch (err) {
        reply({ embeds: [errorEmbed(`Trivia error: ${err.message}`)] });
    } finally {
        client._triviaGames?.delete(guildId);
    }
}

// ═══════════ TTS COMMAND ═══════════
const ttsCommand = {
    name: 'tts',
    aliases: ['say', 'announce'],
    description: 'AI voice announcement (ElevenLabs TTS).',
    usage: 'tts <message>',
    category: 'Fun',
    cooldown: 15,
    slash: new SlashCommandBuilder()
        .setName('tts')
        .setDescription('AI voice announcement')
        .addStringOption(opt => opt.setName('message').setDescription('Message to speak').setRequired(true)),

    async execute({ client, message, args }) {
        const text = args.join(' ');
        if (!text) return message.reply({ embeds: [errorEmbed('Please provide a message.')] });
        await handleTTS(client, message, text);
    },

    async slashExecute({ client, interaction }) {
        const text = interaction.options.getString('message');
        await interaction.deferReply();
        await handleTTS(client, interaction, text, true);
    },
};

async function handleTTS(client, ctx, text, isSlash = false) {
    const reply = isSlash ? (c) => ctx.editReply(c) : null;
    let loading;
    if (!isSlash) {
        loading = await ctx.reply({ embeds: [{ description: '🗣️ Generating TTS...', color: 0x000000 }] });
    }
    const editReply = isSlash ? reply : (c) => loading.edit(c);

    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) return editReply({ embeds: [errorEmbed('ElevenLabs API key not configured.')] });

    // Check if user is in a voice channel
    const member = ctx.member;
    const voiceChannel = member?.voice?.channel;

    try {
        const voiceId = '21m00Tcm4TlvDq8ikWAM'; // Rachel
        const ttsBody = JSON.stringify({
            text: text.slice(0, 500),
            model_id: 'eleven_multilingual_v2',
            voice_settings: { stability: 0.5, similarity_boost: 0.5 },
        });

        const audioData = await new Promise((resolve, reject) => {
            const req = https.request({
                hostname: 'api.elevenlabs.io',
                path: `/v1/text-to-speech/${voiceId}`,
                method: 'POST',
                headers: {
                    'xi-api-key': apiKey,
                    'Content-Type': 'application/json',
                },
            }, (res) => {
                const chunks = [];
                res.on('data', (chunk) => chunks.push(chunk));
                res.on('end', () => {
                    if (res.statusCode !== 200) {
                        reject(new Error(`TTS API error: ${res.statusCode}`));
                        return;
                    }
                    resolve(Buffer.concat(chunks));
                });
            });

            req.on('error', reject);
            req.write(ttsBody);
            req.end();

            setTimeout(() => { req.destroy(); reject(new Error('TTS timeout')); }, 15000);
        });

        // ─── Speak in VC via Lavalink ─────────────────────────────────────────
        if (voiceChannel && client.shoukaku && client.shoukaku.nodes.size > 0) {

            // Save temp file
            const ttsId = `tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            const tempFile = path.join(os.tmpdir(), `${ttsId}.mp3`);
            fs.writeFileSync(tempFile, audioData);

            // Register a one-shot HTTP route on the Express dashboard server
            // so Lavalink can fetch the audio via HTTP
            const dashPort = parseInt(process.env.DASHBOARD_PORT) || 3000;
            const ttsUrl = `http://127.0.0.1:${dashPort}/tts/${ttsId}`;

            // Store in global tts map (Dashboard server handles /tts/:id)
            if (!client._ttsFiles) client._ttsFiles = new Map();
            client._ttsFiles.set(ttsId, tempFile);

            // Auto-cleanup after 60s
            setTimeout(() => {
                try { fs.unlinkSync(tempFile); } catch { }
                client._ttsFiles.delete(ttsId);
            }, 60000);

            // Get or create a player for the voice channel
            const { getPlayer, createPlayer } = require('../player/PlayerManager');
            let player = getPlayer(client, ctx.guild);
            const wasPlaying = player?.playing && player?.current;

            if (!player) {
                player = await createPlayer(client, ctx.guild, voiceChannel, ctx.channel);
            }

            // Resolve TTS track via Lavalink
            const node = client.shoukaku.nodes.values().next().value;
            if (node) {
                try {
                    const result = await node.rest.resolve(ttsUrl);
                    if (result?.data) {
                        const ttsTrack = Array.isArray(result.data) ? result.data[0] : result.data;
                        if (ttsTrack?.encoded) {
                            if (!wasPlaying) {
                                // Play immediately
                                await player.player.playTrack({ track: { encoded: ttsTrack.encoded } });
                            } else {
                                // Insert as next in queue
                                const { Track } = require('../player/PlayerManager');
                                const ttsTrackObj = new Track({
                                    title: `TTS: ${truncate(text, 30)}`,
                                    author: 'Mnyelle TTS',
                                    url: ttsUrl,
                                    duration: 30000,
                                    encoded: ttsTrack.encoded,
                                    requester: member,
                                });
                                player.queue.unshift(ttsTrackObj);
                            }
                        }
                    }
                } catch (lavalinkErr) {
                    console.warn('[TTS] Lavalink play failed, falling back to file:', lavalinkErr.message);
                }
            }

            const embed = new EmbedBuilder()
                .setTitle('🗣️ TTS Announcement')
                .setDescription(`**Message:** ${truncate(text, 200)}\n\n🎙️ Speaking in **${voiceChannel.name}**`)
                .setColor(Colors.PRIMARY)
                .setFooter({ text: `By ${(ctx.author || ctx.user).displayName} | Mnyelle Music` });

            return editReply({ embeds: [embed] });
        }

        // ─── Fallback: send as file if not in VC ─────────────────────────────
        const tempFile = path.join(os.tmpdir(), `mnyelle-tts-${Date.now()}.mp3`);
        fs.writeFileSync(tempFile, audioData);

        const { AttachmentBuilder } = require('discord.js');
        const attachment = new AttachmentBuilder(tempFile, { name: 'announcement.mp3' });

        const embed = new EmbedBuilder()
            .setTitle('🗣️ TTS Announcement')
            .setDescription(`**Message:** ${truncate(text, 200)}\n\n*(Join a voice channel for direct VC playback)*`)
            .setColor(Colors.PRIMARY)
            .setFooter({ text: `By ${(ctx.author || ctx.user).displayName} | Mnyelle Music` });

        await editReply({ embeds: [embed], files: [attachment] });

        // Cleanup
        try { fs.unlinkSync(tempFile); } catch { }

    } catch (err) {
        editReply({ embeds: [errorEmbed(`TTS error: ${err.message?.slice(0, 200)}`)] });
    }
}

// ═══════════ HELP COMMAND ═══════════
const helpCommand = {
    name: 'help',
    aliases: ['h', 'commands'],
    description: 'Show all available commands.',
    usage: 'help [command]',
    category: 'General',
    cooldown: 3,
    slash: new SlashCommandBuilder()
        .setName('help')
        .setDescription('Show all available commands')
        .addStringOption(opt => opt.setName('command').setDescription('Specific command name').setRequired(false)),

    async execute({ client, message, args, prefix }) {
        if (args[0]) {
            const cmd = client.commands.get(args[0].toLowerCase()) || client.aliases.get(args[0].toLowerCase());
            if (!cmd) return message.reply({ embeds: [errorEmbed('Command not found.')] });

            const embed = new EmbedBuilder()
                .setTitle(`📖 Command: ${cmd.name}`)
                .setDescription(cmd.description || 'No description.')
                .addFields(
                    { name: 'Usage', value: `\`${prefix}${cmd.usage || cmd.name}\``, inline: true },
                    { name: 'Aliases', value: cmd.aliases?.length ? cmd.aliases.map(a => `\`${a}\``).join(', ') : 'None', inline: true },
                    { name: 'Category', value: cmd.category || 'General', inline: true },
                    { name: 'Cooldown', value: `${cmd.cooldown || 3}s`, inline: true },
                )
                .setColor(Colors.PRIMARY)
                .setFooter({ text: 'Mnyelle Music' });
            return message.reply({ embeds: [embed] });
        }

        const categories = {};
        for (const [, cmd] of client.commands) {
            const cat = cmd.category || 'General';
            if (!categories[cat]) categories[cat] = [];
            categories[cat].push(cmd.name);
        }

        const embed = new EmbedBuilder()
            .setTitle('🎵 Mnyelle Music — Commands')
            .setDescription(`Prefix: \`${prefix}\` | Use \`${prefix}help <command>\` for details\nSlash commands also available!`)
            .setColor(Colors.PRIMARY)
            .setFooter({ text: `${client.commands.size} commands | Mnyelle Music v2.0.0` });

        const categoryEmojis = {
            Music: '🎵', Filters: '🎛️', Playlist: '📂', Download: '📥',
            Admin: '⚙️', Stats: '📊', Fun: '🎮', General: '📖',
        };

        for (const [cat, cmds] of Object.entries(categories)) {
            const emoji = categoryEmojis[cat] || '📌';
            embed.addFields({
                name: `${emoji} ${cat}`,
                value: cmds.map(c => `\`${c}\``).join(', '),
                inline: false,
            });
        }

        message.reply({ embeds: [embed] });
    },

    async slashExecute({ client, interaction }) {
        const cmdName = interaction.options.getString('command');

        if (cmdName) {
            const cmd = client.commands.get(cmdName) || client.aliases.get(cmdName);
            if (!cmd) return interaction.reply({ embeds: [errorEmbed('Command not found.')], ephemeral: true });

            const embed = new EmbedBuilder()
                .setTitle(`📖 Command: ${cmd.name}`)
                .setDescription(cmd.description || 'No description.')
                .addFields(
                    { name: 'Usage', value: `\`>${cmd.usage || cmd.name}\``, inline: true },
                    { name: 'Category', value: cmd.category || 'General', inline: true },
                )
                .setColor(Colors.PRIMARY);
            return interaction.reply({ embeds: [embed] });
        }

        const categories = {};
        for (const [, cmd] of client.commands) {
            const cat = cmd.category || 'General';
            if (!categories[cat]) categories[cat] = [];
            categories[cat].push(cmd.name);
        }

        const embed = new EmbedBuilder()
            .setTitle('🎵 Mnyelle Music — Commands')
            .setDescription('Use `/help <command>` for details')
            .setColor(Colors.PRIMARY);

        const categoryEmojis = {
            Music: '🎵', Filters: '🎛️', Playlist: '📂', Download: '📥',
            Admin: '⚙️', Stats: '📊', Fun: '🎮', General: '📖',
        };

        for (const [cat, cmds] of Object.entries(categories)) {
            const emoji = categoryEmojis[cat] || '📌';
            embed.addFields({
                name: `${emoji} ${cat}`,
                value: cmds.map(c => `\`${c}\``).join(', '),
                inline: false,
            });
        }

        interaction.reply({ embeds: [embed] });
    },
};

// ═══════════ PING COMMAND ═══════════
const pingCommand = {
    name: 'ping',
    aliases: [],
    description: 'Check bot latency.',
    usage: 'ping',
    category: 'General',
    cooldown: 3,
    slash: new SlashCommandBuilder().setName('ping').setDescription('Check bot latency'),

    async execute({ client, message }) {
        const sent = await message.reply({ embeds: [{ description: '🏓 Pinging...', color: Colors.DARK }] });
        const latency = sent.createdTimestamp - message.createdTimestamp;
        sent.edit({
            embeds: [new EmbedBuilder()
                .setTitle('🏓 Pong!')
                .addFields(
                    { name: 'Bot Latency', value: `\`${latency}ms\``, inline: true },
                    { name: 'API Latency', value: `\`${Math.round(client.ws.ping)}ms\``, inline: true },
                )
                .setColor(Colors.PRIMARY)],
        });
    },

    async slashExecute({ client, interaction }) {
        const sent = await interaction.reply({ content: '🏓 Pinging...', fetchReply: true });
        const latency = sent.createdTimestamp - interaction.createdTimestamp;
        interaction.editReply({
            content: null,
            embeds: [new EmbedBuilder()
                .setTitle('🏓 Pong!')
                .addFields(
                    { name: 'Bot Latency', value: `\`${latency}ms\``, inline: true },
                    { name: 'API Latency', value: `\`${Math.round(client.ws.ping)}ms\``, inline: true },
                )
                .setColor(Colors.PRIMARY)],
        });
    },
};

// ═══════════ BOT INFO COMMAND ═══════════
const botinfoCommand = {
    name: 'botinfo',
    aliases: ['info', 'about'],
    description: 'Show bot information.',
    usage: 'botinfo',
    category: 'General',
    cooldown: 5,
    slash: new SlashCommandBuilder().setName('botinfo').setDescription('Show bot information'),

    async execute({ client, message }) {
        const embed = buildBotInfoEmbed(client);
        message.reply({ embeds: [embed] });
    },

    async slashExecute({ client, interaction }) {
        const embed = buildBotInfoEmbed(client);
        interaction.reply({ embeds: [embed] });
    },
};

function buildBotInfoEmbed(client) {
    const uptime = formatUptime(client.uptime);
    const memUsage = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1);

    return new EmbedBuilder()
        .setTitle('🎵 Mnyelle Music')
        .setDescription('Advanced Discord Music Bot — Node.js Edition')
        .addFields(
            { name: '🏗️ Version', value: '`v2.0.0`', inline: true },
            { name: '🏠 Guilds', value: `\`${client.guilds.cache.size}\``, inline: true },
            { name: '👥 Users', value: `\`${client.guilds.cache.reduce((a, g) => a + g.memberCount, 0)}\``, inline: true },
            { name: '⏱️ Uptime', value: `\`${uptime}\``, inline: true },
            { name: '💾 Memory', value: `\`${memUsage} MB\``, inline: true },
            { name: '🎵 Players', value: `\`${client.players.size}\``, inline: true },
        )
        .setColor(Colors.PRIMARY)
        .setFooter({ text: 'Mnyelle Music — Powered by RaiX Development™' });
}

function formatUptime(ms) {
    const days = Math.floor(ms / 86400000);
    const hours = Math.floor((ms % 86400000) / 3600000);
    const minutes = Math.floor((ms % 3600000) / 60000);
    return `${days}d ${hours}h ${minutes}m`;
}

module.exports = [
    triviaCommand,
    ttsCommand,
    helpCommand,
    pingCommand,
    botinfoCommand,
];
