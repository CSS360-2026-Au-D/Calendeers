import {
  ModalBuilder, TextInputBuilder, TextInputStyle, LabelBuilder,
  FileUploadBuilder, MessageFlags
} from "discord.js";
import {
  getCalendar, removeCalendar, getSchedule, removeSchedule,
  getCompletedAssignments, removeCompletedAssignments
} from "../services/calendarStore.js";
import {
  getUpcomingEvents, getMissingAssignments, CanvasFeedError
} from "../services/canvasFeed.js";
import { formatClassSchedule } from "../services/classSchedule.js";
import {
  safeText, formatUpcomingEvents, formatMissingAssignments, buildMarkDoneMenu
} from "./formatters.js";

function canvasErrorMessage(error, fallback) {
  return error instanceof CanvasFeedError ? error.message : fallback;
}

export async function handleHelp(interaction) {
  await interaction.reply({
    content: [
      "**Calendeers Help**",
      "Start with `/connect`: enter your Canvas Calendar Feed URL and upload your Register.UW class schedule `.ics` file.",
      "",
      "**Commands**",
      "• `/help` — Show this guide.",
      "• `/connect` — Link or replace your Canvas feed and Register.UW class schedule.",
      "• `/classes` — View your classes, meeting days, times, and locations.",
      "• `/schedule` — View upcoming Canvas calendar events, including assignments.",
      "• `/upcoming-assignments number-of-days:<1-30> [course:<name>]` — View assignments and quizzes due in the next 1-30 days; optionally filter by course.",
      "• `/missing [days:<1-120>]` — View past-due Canvas assignments (14 days by default). Use the menu to mark submitted assignments as done; the feed cannot verify submission status.",
      "• `/disconnect` — Remove your linked calendars and saved completion marks.",
      "• `/ping` — Check whether Calendeers is online.",
      "• `/status` — Check your calendar connection status.",
      "",
      "Calendeers also sends daily assignment reminders and welcomes new server members."
    ].join("\n"),
    flags: MessageFlags.Ephemeral
  });
}

export async function handlePing(interaction) {
  await interaction.reply(
    "Heya! Calendeers is online!"
  );
}

export async function handleConnect(interaction) {
  const urlInput = new TextInputBuilder()
    .setCustomId("calendar_url")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("https://canvas.uw.edu/feeds/...")
    .setRequired(true)
    .setMaxLength(1000);

  const fileInput = new FileUploadBuilder()
    .setCustomId("schedule_file")
    .setMinValues(1)
    .setMaxValues(1)
    .setRequired(true);

  const modal = new ModalBuilder()
    .setCustomId("connect_calendar")
    .setTitle("Connect Your Calendars")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Canvas Calendar Feed URL")
        .setTextInputComponent(urlInput),
      new LabelBuilder()
        .setLabel("Register.UW Class Schedule (.ics)")
        .setFileUploadComponent(fileInput)
    );

  await interaction.showModal(modal);
}

export async function handleDisconnect(interaction) {
  const removedCalendar = removeCalendar(interaction.user.id);
  const removedSchedule = removeSchedule(interaction.user.id);
  removeCompletedAssignments(interaction.user.id);
  const removed = removedCalendar || removedSchedule;

  await interaction.reply({
    content: removed
      ? "✅ Your calendars were removed."
      : "You don't have a connected calendar.",
    flags: MessageFlags.Ephemeral
  });
}

export async function handleSchedule(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const url = getCalendar(interaction.user.id);

    if (!url) {
      await interaction.editReply(
        "Please use `/connect` first."
      );
      return;
    }

    const events = await getUpcomingEvents(url);

    if (events.length === 0) {
      await interaction.editReply(
        "📅 No upcoming calendar events found."
      );
      return;
    }

    await interaction.editReply({
      content: formatUpcomingEvents(
        events,
        "Your Upcoming Canvas Events"
      ),
      allowedMentions: { parse: [] }
    });

  } catch (error) {
    console.error("Failed to load schedule:", error);
    await interaction.editReply(
      canvasErrorMessage(error, "Unable to load your Canvas calendar. Please check your feed connection.")
    );
  }
}

export async function handleUpcomingAssignments(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const numberOfDays = interaction.options.getInteger("number-of-days");
    const course = interaction.options.getString("course")?.trim() || null;

    if (!Number.isInteger(numberOfDays) ||
        numberOfDays < 1 ||
        numberOfDays > 30) {
      await interaction.editReply("Please enter a number between 1 and 30.");
      return;
    }

    const url = getCalendar(interaction.user.id);

    if (!url) {
      await interaction.editReply("Please use `/connect` first.");
      return;
    }

    const events = await getUpcomingEvents(url, {
      numberOfDays, course, assignmentsOnly: true
    });

    if (events.length === 0) {
      await interaction.editReply(
        `📅 No upcoming assignments found ` +
        `within the next ${numberOfDays} days` +
        (course ? ` for "${safeText(course, 60)}"` : "") +
        `.`
      );
      return;
    }

    await interaction.editReply({
      content: formatUpcomingEvents(
        events,
        `Your Upcoming Assignments (Next ${numberOfDays} Days` +
        (course ? `, ${safeText(course, 60)}` : "") +
        `)`
      ),
      allowedMentions: { parse: [] }
    });

  } catch (error) {
    console.error("Failed to load upcoming assignments:", error);
    await interaction.editReply(
      canvasErrorMessage(error, "Unable to retrieve your upcoming assignments. Please check your Canvas connection.")
    );
  }
}

export async function handleMissing(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const lookbackDays =
      interaction.options.getInteger("days") ?? 14;
    const url = getCalendar(interaction.user.id);

    if (!url) {
      await interaction.editReply(
        "Please use `/connect` first."
      );
      return;
    }

    const missing = await getMissingAssignments(url, {
      lookbackDays,
      completedIds: getCompletedAssignments(interaction.user.id)
    });

    if (missing.length === 0) {
      await interaction.editReply(
        `🎉 No missing assignments in the past ${lookbackDays} days!`
      );
      return;
    }

    await interaction.editReply({
      content: formatMissingAssignments(missing, lookbackDays),
      components: [buildMarkDoneMenu(missing)],
      allowedMentions: { parse: [] }
    });

  } catch (error) {
    console.error("Failed to load missing assignments:", error);
    await interaction.editReply(
      canvasErrorMessage(error, "Unable to check your missing assignments. Please check your Canvas connection.")
    );
  }
}

export async function handleClasses(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const schedule = getSchedule(interaction.user.id);

    if (!schedule) {
      await interaction.editReply(
        "Please use `/connect` and upload your Register.UW " +
        "`.ics` schedule first."
      );
      return;
    }

    await interaction.editReply({
      content: formatClassSchedule(schedule),
      allowedMentions: { parse: [] }
    });

  } catch (error) {
    console.error("Failed to load classes:", error);
    await interaction.editReply(
      "Unable to load your class schedule. " +
      "Please try `/connect` again."
    );
  }
}
export async function handleStatus(interaction) {
  const calendar = getCalendar(interaction.user.id);
  const schedule = getSchedule(interaction.user.id);

  await interaction.reply({
    content: [
      "**Your Connection Status**",
      `Canvas Calendar: ${calendar ? "✅ Connected" : "❌ Not connected"}`,
      `Class Schedule: ${schedule ? "✅ Connected" : "❌ Not connected"}`,
      "",
      "Use `/connect` to update your calendars."
    ].join("\n"),
    flags: MessageFlags.Ephemeral
  });
}