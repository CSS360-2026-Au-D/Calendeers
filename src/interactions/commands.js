import {
  ModalBuilder, TextInputBuilder, TextInputStyle, LabelBuilder,
  FileUploadBuilder, MessageFlags
} from "discord.js";
import {
  getCalendar, removeCalendar, getSchedule, removeSchedule,
  getCompletedAssignments, getCompletedAssignmentTimes, removeCompletedAssignments,
  removeDailyPlan
} from "../services/calendarStore.js";
import {
  getUpcomingEvents, getMissingAssignments, getWeeklySummary, CanvasFeedError
} from "../services/canvasFeed.js";
import { formatClassSchedule } from "../services/classSchedule.js";
import { invalidateDailyPlanSelection } from "../services/dailyPlanInteraction.js";
import {
  safeText, formatUpcomingEvents, formatUpcomingAssignments,
  formatMissingAssignments, formatWeeklySummary, buildMarkDoneMenu
} from "./formatters.js";

function canvasErrorMessage(error, fallback) {
  return error instanceof CanvasFeedError ? error.message : fallback;
}

export async function handleHelp(interaction) {
  await interaction.reply({
    content: [
      "**Calendeers Help**",
      "Start with `/connect`: enter your Canvas Calendar Feed URL and upload your Register.UW class schedule `.ics` file. Run it again to replace them.",
      "",
      "**Commands**",
      "• `/help` — Show this guide.",
      "• `/connect` — Link or replace both calendars.",
      "• `/classes` — View saved classes, meeting days, times, and locations.",
      "• `/schedule` — View upcoming Canvas events, including assignments and other events.",
      "• `/upcoming-assignments number-of-days:<1-30> [course:<name>] [output-format:<due-date|by-class>]` — Show assignments and quizzes only. `due-date` (default) lists soonest first; `by-class` groups by course, then due date. Unknown courses appear under Other / Unassigned.",
      "• `/missing [days:<1-120>]` — Show past-due assignments (14 days by default). Use the menu to mark submitted assignments as done; Canvas feeds cannot confirm submissions.",
      "• `/weekly-summary` — See work marked done this past week, work due last week not marked done, and assignments due in the next 7 days.",
      "• `/daily-plan set time:18:45` — Choose up to five assignments due in the next 30 days and press Save plan. Enter a future time today in Pacific Time (24-hour clock); enable DMs for your reminder.",
      "• `/daily-plan view` — View your plan and reminder status.",
      "• `/daily-plan clear` — Remove your plan and cancel its pending reminder.",
      "• `/disconnect` — Remove your linked calendars, saved completion marks, and daily plan.",
      "• `/ping` — Check whether Calendeers is online.",
      "• `/status` — Check which calendars are connected.",
      "• `/privacy` — Learn how saved data is handled.",
      "",
      "A daily check posts daily assignment reminders for work due in 1 or 3 days in the configured channel."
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
  const removedPlan = removeDailyPlan(interaction.user.id);
  invalidateDailyPlanSelection(interaction.user.id);
  const removed = removedCalendar || removedSchedule;

  await interaction.reply({
    content: removed
      ? "✅ Your calendars were removed."
      : removedPlan ? "✅ Your daily plan was removed." : "You don't have a connected calendar.",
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
    const courseInput = interaction.options.getString("course");
    const outputFormat = interaction.options.getString("output-format") ?? "due-date";

    if (!Number.isInteger(numberOfDays) ||
        numberOfDays < 1 ||
        numberOfDays > 30) {
      await interaction.editReply("Please enter a number between 1 and 30.");
      return;
    }

    if (outputFormat !== "due-date" && outputFormat !== "by-class") {
      await interaction.editReply("Please choose a valid output format: due-date or by-class.");
      return;
    }

    if (courseInput !== null && courseInput !== undefined &&
        (typeof courseInput !== "string" ||
         !courseInput.trim() || courseInput.length > 100)) {
      await interaction.editReply("Please enter a course name between 1 and 100 characters.");
      return;
    }
    const course = courseInput?.trim() || null;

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
      content: formatUpcomingAssignments(
        events,
        `Your Upcoming Assignments (Next ${numberOfDays} Days` +
        (course ? `, ${safeText(course, 60)}` : "") +
        `)`,
        outputFormat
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

export async function handleWeeklySummary(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const url = getCalendar(interaction.user.id);

    if (!url) {
      await interaction.editReply(
        "Please use `/connect` first."
      );
      return;
    }

    const summary = await getWeeklySummary(url, {
      completedTimes: getCompletedAssignmentTimes(interaction.user.id)
    });

    await interaction.editReply({
      content: formatWeeklySummary(summary),
      allowedMentions: { parse: [] }
    });

  } catch (error) {
    console.error("Failed to load weekly summary:", error);
    await interaction.editReply(
      canvasErrorMessage(error, "Unable to build your weekly summary. Please check your Canvas connection.")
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
export async function handlePrivacy(interaction) {
  await interaction.reply({
    content: [
      "**Privacy Information**",
      "",
      "Your Canvas calendar link, class schedule, and daily plan—including selected assignments and reminder time—are encrypted when stored.",
      "Your Discord user ID is used to associate these records with your account and is not encrypted.",
      "Completed-assignment IDs and the times you marked them done are saved without encryption.",
      "",
      "Calendeers uses this data to show your classes and assignments and send reminders.",
      "Automatic assignment reminders may appear in a configured Discord channel; daily-plan reminders are sent by DM.",
      "Your completed assignment IDs are also saved, but are not encrypted.",
      "",
      "",
      "Use /disconnect to remove the bot’s saved calendars, class schedule, completion marks, and daily plan.",
      "Disconnecting does not delete reminders already posted to Discord."
    ].join("\n"),
    flags: MessageFlags.Ephemeral
  });
}