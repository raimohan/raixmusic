/**
 * Mnyelle Music — Message Create Event (Prefix Commands)
 */

const { getPrefix } = require('../utils/database');
const { checkCooldown, errorEmbed } = require('../utils/helpers');

module.exports = {
    name: 'messageCreate',
    once: false,
    async execute(client, message) {
        if (message.author.bot || !message.guild) return;

        const prefix = getPrefix(message.guild.id);
        if (!message.content.startsWith(prefix) && !message.content.startsWith(`<@${client.user.id}>`)) return;

        // Handle mention prefix
        let content = message.content;
        let usedPrefix = prefix;
        if (content.startsWith(`<@${client.user.id}>`)) {
            content = content.slice(`<@${client.user.id}>`.length).trim();
            usedPrefix = `<@${client.user.id}> `;
        } else {
            content = content.slice(prefix.length);
        }

        const args = content.trim().split(/\s+/);
        const commandName = args.shift()?.toLowerCase();
        if (!commandName) return;

        const command = client.commands.get(commandName) || client.aliases.get(commandName);
        if (!command) return;

        // Cooldown check
        const cooldownTime = command.cooldown || 3;
        const remaining = checkCooldown(message.author.id, command.name, cooldownTime);
        if (remaining) {
            return message.reply({
                embeds: [errorEmbed(`Please wait **${remaining}s** before using this command again.`)],
            });
        }

        // Permission check
        if (command.permissions) {
            const missing = message.member.permissions.missing(command.permissions);
            if (missing.length > 0) {
                return message.reply({
                    embeds: [errorEmbed(`You need the following permissions: \`${missing.join(', ')}\``)],
                });
            }
        }

        // Owner only check
        if (command.ownerOnly && !client.ownerIds.includes(message.author.id)) {
            return message.reply({
                embeds: [errorEmbed('This command is owner-only.')],
            });
        }

        try {
            await command.execute({ client, message, args, prefix });
        } catch (error) {
            console.error(`[Command] Error in ${command.name}:`, error);
            message.reply({
                embeds: [errorEmbed(`An error occurred: ${error.message?.slice(0, 200)}`)],
            }).catch(() => { });
        }
    },
};
