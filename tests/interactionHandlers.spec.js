import { expect } from "chai";
import axios from "axios";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MessageFlags } from "discord.js";
import event from "../src/events/interactionCreate.js";
import { handleSchedule } from "../src/interactions/commands.js";
import { handleMarkDone } from "../src/interactions/components.js";
import {
  getCalendar, getSchedule, getCompletedAssignments,
  saveCalendar, saveSchedule, markAssignmentsCompleted
} from "../src/services/calendarStore.js";

const feedURL = "https://canvas.uw.edu/feeds/calendars/user_test.ics";
const attachment = {
  name: "schedule.ics",
  url: "https://cdn.discordapp.com/attachments/schedule.ics",
  size: 100
};
const classCalendar = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:class-1",
  "SUMMARY:CSE 331 A",
  "DTSTART:20261103T143000Z",
  "DTEND:20261103T153000Z",
  "RRULE:FREQ=WEEKLY;BYDAY=MO",
  "END:VEVENT",
  "END:VCALENDAR"
].join("\r\n");

function icsDate(timestamp) {
  return new Date(timestamp).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function canvasCalendar() {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:event-assignment-upcoming",
    "SUMMARY:Assignment: Future work [CSE 331 A]",
    `DTSTART:${icsDate(Date.now() + 2 * 86400000)}`,
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:event-calendar-upcoming",
    "SUMMARY:Class meeting [CSE 331 A]",
    `DTSTART:${icsDate(Date.now() + 86400000)}`,
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:event-assignment-late",
    "SUMMARY:Assignment: Late work [CSE 331 A]",
    `DTSTART:${icsDate(Date.now() - 2 * 86400000)}`,
    "END:VEVENT",
    "END:VCALENDAR"
  ].join("\r\n");
}

function interaction(type, name, options = {}) {
  const result = {
    user: { id: options.user || "user-one" },
    commandName: name,
    customId: name,
    values: options.values || [],
    options: {
      getInteger: key => options[key] ?? null,
      getString: key => options[key] ?? null
    },
    isChatInputCommand: () => type === "command",
    isStringSelectMenu: () => type === "menu",
    isModalSubmit: () => type === "modal",
    fields: {
      getTextInputValue: () => options.url ?? feedURL,
      getUploadedFiles: () => options.file === null
        ? undefined
        : { first: () => options.file || attachment }
    },
    reply: async value => { result.response = value; },
    deferReply: async value => { result.deferred = value; },
    editReply: async value => { result.response = value; },
    update: async value => { result.response = value; },
    showModal: async value => { result.modal = value; }
  };
  return result;
}

describe("interaction routing and handlers", () => {
  let directory;
  let previousDirectory;
  let previousKey;
  let originalGet;
  let originalError;
  let requests;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "calendeers-interaction-"));
    previousDirectory = process.env.CALENDAR_DATA_DIR;
    previousKey = process.env.CALENDAR_ENCRYPTION_KEY;
    process.env.CALENDAR_DATA_DIR = directory;
    process.env.CALENDAR_ENCRYPTION_KEY = "a".repeat(64);
    originalGet = axios.get;
    originalError = console.error;
    requests = [];
    axios.get = async url => {
      requests.push(url);
      if (url === feedURL) return { data: canvasCalendar() };
      if (url === attachment.url) return { data: classCalendar };
      throw new Error("Unexpected request");
    };
    console.error = () => {};
  });

  afterEach(() => {
    axios.get = originalGet;
    console.error = originalError;
    if (previousDirectory === undefined) delete process.env.CALENDAR_DATA_DIR;
    else process.env.CALENDAR_DATA_DIR = previousDirectory;
    if (previousKey === undefined) delete process.env.CALENDAR_ENCRYPTION_KEY;
    else process.env.CALENDAR_ENCRYPTION_KEY = previousKey;
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("ignores unknown commands, component IDs, and interaction types", async () => {
    for (const [type, name] of [
      ["command", "unknown"], ["command", "toString"],
      ["menu", "unknown"], ["modal", "unknown"], ["button", "connect_calendar"]
    ]) {
      const request = interaction(type, name);
      await event.execute(request);
      expect(request.response).to.equal(undefined);
      expect(request.deferred).to.equal(undefined);
      expect(request.modal).to.equal(undefined);
    }
    expect(requests).to.deep.equal([]);
  });

  it("routes connect to the existing modal inputs", async () => {
    const request = interaction("command", "connect");
    await event.execute(request);
    const modal = request.modal.toJSON();
    expect(modal.custom_id).to.equal("connect_calendar");
    expect(modal.components[0].component.custom_id).to.equal("calendar_url");
    expect(modal.components[1].component.custom_id).to.equal("schedule_file");
  });

  it("connects both calendars for the submitting user with mocked downloads", async () => {
    const request = interaction("modal", "connect_calendar", {
      url: "webcal://canvas.uw.edu/feeds/calendars/user_test.ics"
    });
    await event.execute(request);
    expect(request.deferred.flags).to.equal(MessageFlags.Ephemeral);
    expect(request.response).to.include("Found 1 class.");
    expect(requests).to.deep.equal([feedURL, attachment.url]);
    expect(getCalendar("user-one")).to.equal(feedURL);
    expect(getSchedule("user-one").courses[0].name).to.equal("CSE 331 A");
    expect(getCalendar("user-two")).to.equal(null);
    expect(getSchedule("user-two")).to.equal(null);
  });

  it("rejects an invalid feed without downloading or saving calendars", async () => {
    const request = interaction("modal", "connect_calendar", { url: "https://evil.example/feed.ics" });
    await event.execute(request);
    expect(request.response).to.include("Could not connect your calendars");
    expect(requests).to.deep.equal([]);
    expect(getCalendar("user-one")).to.equal(null);
    expect(getSchedule("user-one")).to.equal(null);
  });

  it("preserves schedule validation errors without saving either calendar", async () => {
    const request = interaction("modal", "connect_calendar", {
      file: { ...attachment, name: "schedule.txt" }
    });
    await event.execute(request);
    expect(request.response).to.equal("❌ The Register.UW file must be an .ics file.");
    expect(requests).to.deep.equal([feedURL]);
    expect(getCalendar("user-one")).to.equal(null);
    expect(getSchedule("user-one")).to.equal(null);
  });

  it("preserves Canvas connection errors without downloading or saving the schedule", async () => {
    axios.get = async () => { throw new Error("offline"); };
    const request = interaction("modal", "connect_calendar");
    await event.execute(request);
    expect(request.response).to.equal("❌ Unable to connect to Canvas. Please try again.");
    expect(getCalendar("user-one")).to.equal(null);
    expect(getSchedule("user-one")).to.equal(null);
  });

  it("shows schedule and filtered assignments with safe mentions and private replies", async () => {
    saveCalendar("user-one", feedURL);
    const schedule = interaction("command", "schedule");
    await event.execute(schedule);
    expect(schedule.deferred.flags).to.equal(MessageFlags.Ephemeral);
    expect(schedule.response.content).to.include("Your Upcoming Canvas Events");
    expect(schedule.response.content).to.include("Future work");
    expect(schedule.response.content).to.include("Class meeting");
    expect(schedule.response.allowedMentions).to.deep.equal({ parse: [] });

    const upcoming = interaction("command", "upcoming-assignments", {
      "number-of-days": 7, course: "  cse 331  "
    });
    await event.execute(upcoming);
    expect(upcoming.response.content).to.include("Next 7 Days, cse 331");
    expect(upcoming.response.content).to.include("Future work");
    expect(upcoming.response.content).to.not.include("Class meeting");
    expect(upcoming.response.allowedMentions).to.deep.equal({ parse: [] });
  });

  it("reports an empty filtered result and handles Canvas errors in a direct handler", async () => {
    saveCalendar("user-one", feedURL);
    const upcoming = interaction("command", "upcoming-assignments", {
      "number-of-days": 7, course: "OTHER"
    });
    await event.execute(upcoming);
    expect(upcoming.response).to.equal("📅 No upcoming assignments found within the next 7 days for \"OTHER\".");

    axios.get = async () => { throw new Error("offline"); };
    const schedule = interaction("command", "schedule");
    await handleSchedule(schedule);
    expect(schedule.response).to.equal("Unable to connect to Canvas. Please try again.");
  });

  it("renders missing assignments and saves menu selections for the correct user", async () => {
    saveCalendar("user-one", feedURL);
    const missing = interaction("command", "missing", { days: 7 });
    await event.execute(missing);
    expect(missing.response.content).to.include("Late work");
    expect(missing.response.allowedMentions).to.deep.equal({ parse: [] });
    const menu = missing.response.components[0].toJSON().components[0];
    expect(menu.custom_id).to.equal("missing_mark_done");
    expect(menu.options[0].value).to.equal("event-assignment-late");

    const select = interaction("menu", "missing_mark_done", { values: ["event-assignment-late"] });
    await event.execute(select);
    expect(select.response.content).to.include("Marked 1 assignment as done");
    expect(select.response.components).to.deep.equal([]);
    expect(getCompletedAssignments("user-one")).to.deep.equal(["event-assignment-late"]);
    expect(getCompletedAssignments("user-two")).to.deep.equal([]);

    const after = interaction("command", "missing", { days: 7 });
    await event.execute(after);
    expect(after.response).to.equal("🎉 No missing assignments in the past 7 days!");
  });

  it("returns an ephemeral error when a direct menu handler cannot save", async () => {
    const select = interaction("menu", "missing_mark_done");
    select.values = null;
    await handleMarkDone(select);
    expect(select.response).to.deep.equal({
      content: "Unable to save that. Please try again.",
      flags: MessageFlags.Ephemeral
    });
  });

  it("preserves fallback errors when stored data is malformed", async () => {
    fs.writeFileSync(path.join(directory, "calendar-links.json"), "{");
    fs.writeFileSync(path.join(directory, "class-schedules.json"), "{");
    for (const [command, options, expected] of [
      ["schedule", {}, "Unable to load your Canvas calendar. Please check your feed connection."],
      ["upcoming-assignments", { "number-of-days": 7 }, "Unable to retrieve your upcoming assignments. Please check your Canvas connection."],
      ["missing", {}, "Unable to check your missing assignments. Please check your Canvas connection."],
      ["classes", {}, "Unable to load your class schedule. Please try `/connect` again."]
    ]) {
      const request = interaction("command", command, options);
      await event.execute(request);
      expect(request.deferred.flags).to.equal(MessageFlags.Ephemeral);
      expect(request.response).to.equal(expected);
    }
  });

  it("shows classes and disconnects only the requesting user's data", async () => {
    const schedule = { courses: [{ name: "CSE 331 A", meetings: [
      { days: ["MO"], start: 390, end: 450, location: "CSE 405" }
    ] }] };
    for (const user of ["user-one", "user-two"]) {
      saveCalendar(user, feedURL);
      saveSchedule(user, schedule);
      markAssignmentsCompleted(user, ["assignment"]);
    }

    const classes = interaction("command", "classes");
    await event.execute(classes);
    expect(classes.deferred.flags).to.equal(MessageFlags.Ephemeral);
    expect(classes.response.content).to.include("CSE 331 A");
    expect(classes.response.allowedMentions).to.deep.equal({ parse: [] });

    const disconnect = interaction("command", "disconnect");
    await event.execute(disconnect);
    expect(disconnect.response).to.deep.equal({
      content: "✅ Your calendars were removed.",
      flags: MessageFlags.Ephemeral
    });
    expect(getCalendar("user-one")).to.equal(null);
    expect(getSchedule("user-one")).to.equal(null);
    expect(getCompletedAssignments("user-one")).to.deep.equal([]);
    expect(getCalendar("user-two")).to.equal(feedURL);
    expect(getSchedule("user-two")).to.deep.equal(schedule);
    expect(getCompletedAssignments("user-two")).to.deep.equal(["assignment"]);
  });
    it("shows connected calendars privately", async () => {
    saveCalendar("user-one", feedURL);
    saveSchedule("user-one", { courses: [] });

    const request = interaction("command", "status");
    await event.execute(request);

    expect(request.response.content).to.include("Canvas Calendar: ✅ Connected");
    expect(request.response.content).to.include("Class Schedule: ✅ Connected");
    expect(request.response.flags).to.equal(MessageFlags.Ephemeral);
    expect(request.response.content).to.not.include(feedURL);
  });

  it("shows disconnected calendars", async () => {
    saveCalendar("user-two", feedURL);

    const request = interaction("command", "status");
    await event.execute(request);

    expect(request.response.content).to.include("Canvas Calendar: ❌ Not connected");
    expect(request.response.content).to.include("Class Schedule: ❌ Not connected");
    expect(request.response.flags).to.equal(MessageFlags.Ephemeral);
  });

  it("shows a partially connected calendar", async () => {
    saveCalendar("user-one", feedURL);

    const request = interaction("command", "status");
    await event.execute(request);

    expect(request.response.content).to.include("Canvas Calendar: ✅ Connected");
    expect(request.response.content).to.include("Class Schedule: ❌ Not connected");
  });
});