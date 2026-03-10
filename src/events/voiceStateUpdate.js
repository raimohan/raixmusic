/**
 * Mnyelle Music — Voice State Update (auto-disconnect, 24/7) — Lavalink
 */

const { getPlayer } = require('../player/PlayerManager');
const { getServerSettings } = require('../utils/database');
const E = require('../utils/emojis');

module.exports = {
    name: 'voiceStateUpdate',
    once: false,
    async execute(client, oldState, newState) {
        // Bot was disconnected from voice
        if (oldState.member?.id === client.user.id && !newState.channelId) {
            const player = getPlayer(client, oldState.guild);
            if (player) {
                player.destroy();
            }
            return;
        }

        // Check if bot is alone in voice channel
        if (oldState.channelId && oldState.channel) {
            const player = getPlayer(client, oldState.guild);
            if (!player) return;

            if (oldState.channelId !== player.voiceChannel.id) return;

            const members = oldState.channel.members.filter(m => !m.user.bot);
            if (members.size === 0) {
                const settings = getServerSettings(oldState.guild.id);

                if (player.twentyFourSeven || settings.twentyfour_seven) return;

                if (settings.auto_disconnect) {
                    setTimeout(() => {
                        const p = getPlayer(client, oldState.guild);
                        if (!p) return;

                        try {
                            const currentMembers = p.voiceChannel.members?.filter(m => !m.user.bot);
                            if (!currentMembers || currentMembers.size === 0) {
                                p.textChannel?.send({
                                    embeds: [{
                                        description: `${E.STOP} Everyone left the voice channel. Disconnecting.`,
                                        color: 0x000000,
                                    }],
                                }).catch(() => { });
                                p.destroy();
                            }
                        } catch {
                            p.destroy();
                        }
                    }, 30000);
                }
            }
        }
    },
};
