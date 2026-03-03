/**
 * RaiX Music — Player Control Buttons (Discord UI)
 * Updated for Lavalink via Shoukaku
 */

const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
} = require('discord.js');
const { getPlayer } = require('./PlayerManager');

// ═══════════ Main Player Controls ═══════════
function createPlayerButtons() {
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('raix_autoplay').setEmoji('🔁').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('raix_prev').setEmoji('⏮️').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('raix_pauseresume').setEmoji('⏯️').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('raix_skip').setEmoji('⏭️').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('raix_loop').setEmoji('🔂').setStyle(ButtonStyle.Secondary),
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('raix_shuffle').setEmoji('🔀').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('raix_rewind').setEmoji('⏪').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('raix_stop').setEmoji('⏹️').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('raix_forward').setEmoji('⏩').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('raix_replay').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
    );

    return [row1, row2];
}

// ═══════════ Vote Skip Buttons ═══════════
function createVoteSkipButton(current, required) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('raix_voteskip')
            .setLabel(`Vote Skip (${current}/${required})`)
            .setEmoji('⏭️')
            .setStyle(ButtonStyle.Primary),
    );
}

// ═══════════ Sleep Timer Buttons ═══════════
function createSleepTimerButtons() {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('raix_sleep_15').setLabel('15 min').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('raix_sleep_30').setLabel('30 min').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('raix_sleep_60').setLabel('60 min').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('raix_sleep_90').setLabel('90 min').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('raix_sleep_cancel').setLabel('Cancel').setStyle(ButtonStyle.Danger),
    );
}

// ═══════════ Search Result Buttons ═══════════
function createSearchButtons(count) {
    const row = new ActionRowBuilder();
    for (let i = 0; i < Math.min(count, 5); i++) {
        row.addComponents(
            new ButtonBuilder()
                .setCustomId(`raix_searchpick_${i}`)
                .setLabel(`${i + 1}`)
                .setStyle(ButtonStyle.Primary)
        );
    }
    return row;
}

// ═══════════ Button Interaction Handler ═══════════
async function handleButtonInteraction(client, interaction) {
    const { customId, guild, member } = interaction;

    if (!customId.startsWith('raix_')) return;

    const player = getPlayer(client, guild);

    // Search pick buttons — handled in search command collector
    if (customId.startsWith('raix_searchpick_')) return;

    // Sleep timer buttons
    if (customId.startsWith('raix_sleep_')) {
        const value = customId.replace('raix_sleep_', '');

        if (value === 'cancel') {
            const timer = client.sleepTimers.get(guild.id);
            if (timer) {
                clearTimeout(timer);
                client.sleepTimers.delete(guild.id);
            }
            await interaction.update({ content: '⏰ Sleep timer cancelled.', components: [] });
            return;
        }

        const minutes = parseInt(value);
        const existing = client.sleepTimers.get(guild.id);
        if (existing) clearTimeout(existing);

        const timer = setTimeout(() => {
            const p = getPlayer(client, guild);
            if (p) {
                p.destroy();
                interaction.channel?.send({
                    embeds: [{
                        description: `😴 Sleep timer expired (${minutes} min). Disconnected.`,
                        color: 0x000000,
                    }],
                }).catch(() => { });
            }
            client.sleepTimers.delete(guild.id);
        }, minutes * 60 * 1000);

        client.sleepTimers.set(guild.id, timer);
        await interaction.update({ content: `⏰ Sleep timer set for **${minutes} minutes**.`, components: [] });
        return;
    }

    // Vote skip button
    if (customId === 'raix_voteskip') {
        if (!player) return interaction.reply({ content: 'No player active.', ephemeral: true });
        if (!member.voice?.channel || member.voice.channel.id !== player.voiceChannel.id) {
            return interaction.reply({ content: 'You must be in the voice channel.', ephemeral: true });
        }

        let votes = client.voteSkips.get(guild.id);
        if (!votes) {
            votes = new Set();
            client.voteSkips.set(guild.id, votes);
        }

        if (votes.has(member.id)) {
            return interaction.reply({ content: 'You already voted!', ephemeral: true });
        }

        votes.add(member.id);
        const members = player.voiceChannel.members.filter(m => !m.user.bot).size;
        const required = Math.ceil(members * 0.5);

        if (votes.size >= required) {
            client.voteSkips.delete(guild.id);
            player.skip();
            await interaction.update({
                content: `⏭️ Vote skip passed! (${votes.size}/${required})`,
                components: [],
            });
        } else {
            await interaction.update({
                components: [createVoteSkipButton(votes.size, required)],
            });
        }
        return;
    }

    // ═══════════ Player control buttons ═══════════
    if (!player) {
        return interaction.reply({ content: 'I\'m not currently playing.', ephemeral: true });
    }

    if (!member.voice?.channel || member.voice.channel.id !== player.voiceChannel.id) {
        return interaction.reply({
            content: 'You must be in the same voice channel to control the player.',
            ephemeral: true,
        });
    }

    switch (customId) {
        case 'raix_autoplay': {
            player.autoplay = !player.autoplay;
            const status = player.autoplay ? 'enabled' : 'disabled';
            await interaction.reply(`🔁 Autoplay **${status}** by **${member.displayName}**.`);
            break;
        }

        case 'raix_prev': {
            if (player.history.length > 1) {
                player.history.pop();
                const prev = player.history[player.history.length - 1];
                player.queue.unshift(prev);
                player.skip();
                await interaction.reply(`⏮️ Playing previous: \`${prev.title}\``);
            } else {
                await interaction.reply({ content: 'No previous track available.', ephemeral: true });
            }
            break;
        }

        case 'raix_pauseresume': {
            if (player.paused) {
                player.resume();
                await interaction.reply(`▶️ Resumed by **${member.displayName}**.`);
            } else {
                player.pause();
                await interaction.reply(`⏸️ Paused by **${member.displayName}**.`);
            }
            break;
        }

        case 'raix_skip': {
            if (player.current) {
                const title = player.current.title;
                player.skip();
                await interaction.reply(`⏭️ Skipped **${title}** by **${member.displayName}**.`);
            } else {
                await interaction.reply({ content: 'Nothing to skip.', ephemeral: true });
            }
            break;
        }

        case 'raix_loop': {
            if (player.loop === 'off') {
                player.loop = 'track';
                await interaction.reply(`🔂 Track loop **enabled** by **${member.displayName}**.`);
            } else if (player.loop === 'track') {
                player.loop = 'queue';
                await interaction.reply(`🔁 Queue loop **enabled** by **${member.displayName}**.`);
            } else {
                player.loop = 'off';
                await interaction.reply(`➡️ Loop **disabled** by **${member.displayName}**.`);
            }
            break;
        }

        case 'raix_shuffle': {
            if (player.queue.length > 0) {
                player.shuffle();
                await interaction.reply(`🔀 Queue shuffled by **${member.displayName}**.`);
            } else {
                await interaction.reply({ content: 'Queue is empty.', ephemeral: true });
            }
            break;
        }

        case 'raix_rewind': {
            if (player.current) {
                const newPos = Math.max(player.position - 10000, 0);
                await player.seek(newPos);
                await interaction.reply({ content: '⏪ Rewound 10 seconds.', ephemeral: true });
            } else {
                await interaction.reply({ content: 'No track is playing.', ephemeral: true });
            }
            break;
        }

        case 'raix_stop': {
            player.destroy();
            await interaction.reply(`⏹️ Stopped by **${member.displayName}**.`);
            break;
        }

        case 'raix_forward': {
            if (player.current) {
                const newPos = Math.min(player.position + 10000, player.current.duration);
                await player.seek(newPos);
                await interaction.reply({ content: '⏩ Forwarded 10 seconds.', ephemeral: true });
            } else {
                await interaction.reply({ content: 'No track is playing.', ephemeral: true });
            }
            break;
        }

        case 'raix_replay': {
            if (player.current) {
                await player.seek(0);
                await interaction.reply({ content: '🔄 Replaying from the start.', ephemeral: true });
            } else {
                await interaction.reply({ content: 'No track is playing.', ephemeral: true });
            }
            break;
        }

        default:
            break;
    }
}

module.exports = {
    createPlayerButtons,
    createVoteSkipButton,
    createSleepTimerButtons,
    createSearchButtons,
    handleButtonInteraction,
};
