import {
  handleHelp, handlePing, handleConnect, handleDisconnect, handleSchedule,
  handleUpcomingAssignments, handleMissing, handleClasses, handleStatus
} from "../interactions/commands.js";
import { handleMarkDone, handleConnectSubmit } from "../interactions/components.js";
import { MessageFlags } from "discord.js";

export {
  formatEventDate, formatUpcomingEvents, formatMissingAssignments
} from "../interactions/formatters.js";

const commands = new Map([
  ["help", handleHelp],
  ["ping", handlePing],
  ["connect", handleConnect],
  ["disconnect", handleDisconnect],
  ["schedule", handleSchedule],
  ["upcoming-assignments", handleUpcomingAssignments],
  ["missing", handleMissing],
  ["classes", handleClasses],
  ["status", handleStatus]
]);

const event = {
  name: "interactionCreate",

  async execute(interaction) {
    // One handler error must not take the whole bot down, so catch here
    // and tell the user instead of letting the rejection escape.
    try {
      if (interaction.isChatInputCommand()) {
        const handler = commands.get(interaction.commandName);
        if (handler) {
          await handler(interaction);
          return;
        }
      }

      if (
        interaction.isStringSelectMenu() &&
        interaction.customId === "missing_mark_done"
      ) {
        await handleMarkDone(interaction);
        return;
      }

      if (
        interaction.isModalSubmit() &&
        interaction.customId === "connect_calendar"
      ) {
        await handleConnectSubmit(interaction);
      }
    } catch (error) {
      console.error("Interaction handler failed:", error);
      await sendErrorReply(interaction);
    }
  }
};

const ERROR_MESSAGE =
  "Something went wrong while running that command. Please try again.";

async function sendErrorReply(interaction) {
  // The reply can fail too (expired interaction, etc.); log and move on.
  try {
    if (interaction.deferred && !interaction.replied) {
      await interaction.editReply({ content: ERROR_MESSAGE });
    } else if (interaction.replied) {
      await interaction.followUp({
        content: ERROR_MESSAGE,
        flags: MessageFlags.Ephemeral
      });
    } else {
      await interaction.reply({
        content: ERROR_MESSAGE,
        flags: MessageFlags.Ephemeral
      });
    }
  } catch (error) {
    console.error("Failed to send error reply:", error);
  }
}

export default event;