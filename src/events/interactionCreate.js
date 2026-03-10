/**
 * Mnyelle Music — Interaction Create Event (Slash Commands + Buttons)
 */

const { handleButtonInteraction } = require('../player/buttons');
const { checkCooldown, errorEmbed } = require('../utils/helpers');
const E = require('../utils/emojis');

module.exports = {
    name: 'interactionCreate',
    once: false,
    async execute(client, interaction) {
        // ═══════════ Button Interactions ═══════════
        if (interaction.isButton()) {
            try {
                await handleButtonInteraction(client, interaction);
            } catch (error) {
                console.error('[Button] Error:', error);
                if (!interaction.replied && !interaction.deferred) {
                    interaction.reply({ content: `${E.WARNING} An error occurred.`, ephemeral: true }).catch(() => { });
                }
            }
            return;
        }

        // ═══════════ Slash Commands ═══════════
        if (interaction.isChatInputCommand()) {
            const command = client.slashCommands.get(interaction.commandName);
            if (!command) return;

            // Cooldown
            const cooldownTime = command.cooldown || 3;
            const remaining = checkCooldown(interaction.user.id, command.name, cooldownTime);
            if (remaining) {
                return interaction.reply({
                    embeds: [errorEmbed(`Please wait **${remaining}s** before using this command again.`)],
                    ephemeral: true,
                });
            }

            try {
                await command.slashExecute({ client, interaction });
            } catch (error) {
                console.error(`[Slash] Error in ${command.name}:`, error);
                const reply = {
                    embeds: [errorEmbed(`An error occurred: ${error.message?.slice(0, 200)}`)],
                    ephemeral: true,
                };
                if (interaction.replied || interaction.deferred) {
                    interaction.followUp(reply).catch(() => { });
                } else {
                    interaction.reply(reply).catch(() => { });
                }
            }
            return;
        }

        // ═══════════ Autocomplete ═══════════
        if (interaction.isAutocomplete()) {
            const command = client.slashCommands.get(interaction.commandName);
            if (command?.autocomplete) {
                try {
                    await command.autocomplete({ client, interaction });
                } catch {
                    interaction.respond([]).catch(() => { });
                }
            }
        }
    },
};
