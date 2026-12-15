[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://github.com/codespaces/new?hide_repo_select=true&ref=main&repo=542440024)

# Javascript Discord To-Do Reminder with GitHub Codespaces

Have your personal assistant in your discord server to remind what assignments need to be complited and customize the bot based on your own work pace!

This bot is currently under development, version 2.1 should be released by end of 2026. Stay tuned!

## Calendar commands

- `/connect` links your Canvas calendar feed URL and uploads your Register.UW class schedule `.ics`. Run it again to replace either one.
- `/classes` privately shows all classes from your saved Register.UW schedule, with meeting days, times, locations, and the number of unique classes.
- `/schedule` shows upcoming calendar events, including assignments.
- `/disconnect` removes your linked Canvas feed, class schedule, saved assignment completion marks, and daily plan. It also invalidates any open daily-plan assignment selection, even if you have no connected calendar.
- `/upcoming-assignments number-of-days:<1-30> [course:<name>] [output-format:<due-date|by-class>]` shows Canvas assignments and quizzes due within the specified number of days. `due-date` (default) lists all assignments from soonest to latest; `by-class` separates them by Canvas course, with undetermined courses under Other / Unassigned. You can combine either format with the optional course filter. Class meetings and other calendar events are excluded; `/schedule` still shows all upcoming Canvas events.
- `/missing [days]` privately lists Canvas assignments that are past due (in the last 14 days by default, up to 120) with a link and how late each one is. Canvas calendar feeds don't include submission status, so use the menu under the list to mark assignments you've already turned in as done and they won't show up again.
- `/weekly-summary` privately shows a reflection of your week: the assignments you marked done during the past 7 days, anything due last week that still isn't marked done, and what's due in the upcoming 7 days.
- `/daily-plan set time:HH:MM` privately lists assignments due in the next 30 days. Choose up to five across the menu pages and press **Save plan**. The time is today in Pacific Time, using a 24-hour clock (for example, `/daily-plan set time:18:30`). Saving replaces your previous plan.
- `/daily-plan view` shows today's saved assignments and reminder status. `/daily-plan clear` removes the plan and cancels its pending reminder.

The planner sends a private DM at the chosen time; enable DMs from the bot's server. Plans expire at midnight Pacific Time. If the bot is offline at the selected time, it attempts delivery when it restarts that day. Checks run every 30 seconds. A failed DM is shown in `/daily-plan view`; enable DMs and create a new plan to try again. On the fall daylight-saving transition, an ambiguous time uses its earliest occurrence still in the future; nonexistent spring-forward times are rejected.

## Privacy and stored data

The bot stores calendar URLs, class schedules, and daily plans in the configured data directory (`data/` by default), encrypted with `CALENDAR_ENCRYPTION_KEY`. A daily plan contains the Discord user ID as its storage key and an encrypted snapshot of assignment identifiers, titles, courses, due dates, reminder time and delivery status. It does not store a calendar feed URL in the plan. Completed-assignment identifiers are stored separately. `/privacy` privately explains how your data is stored and removed. `/disconnect` removes the connected calendars, completed identifiers, and daily plan, and invalidates any open daily-plan assignment selection, even if no calendar is connected. The data directory is excluded from Git; if `CALENDAR_DATA_DIR` points elsewhere, keep that directory private and outside version control.

To prevent duplicate DMs after a restart, delivery is recorded as attempted before contacting Discord. A crash during that short interval can result in a missed reminder; `/daily-plan view` reports an unknown delivery status rather than retrying. Run only one bot process against a data directory: the JSON store does not coordinate concurrent processes.

## Release notes

### v2.1

- Added private daily assignment plans with custom Pacific-time DM reminders, persistent storage, replacement, and automatic expiration.
- Disconnect now clears saved daily plans and invalidates open assignment selections; `/privacy` explains daily-plan storage and removal.

## Other commands

- `/ping` checks whether Calendeers is online.
- `/help` explains all commands and how to get started.
- `/status` privately shows whether your Canvas feed and class schedule are connected.
- `/privacy` privately explains how user data is stored, used, and removed.

## Automatic features

- Calendeers posts assignment reminders in the configured channel for connected users when work is due in 1 or 3 days; work marked done is excluded.
- When a member joins, Calendeers posts a welcome message if a welcome channel is configured.

## Setup

Copy `.env-sample` to `.env` and fill in:

- `TOKEN` — your Discord bot token.
- `CALENDAR_ENCRYPTION_KEY` — 64 hex characters used to encrypt saved calendar links. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

Then run `npm install` and `npm start`. Run the tests with `npm test` and `npm run test:smoke`.

## Software bill of materials (SBOM)

Only the newest SBOM matches the current dependencies. The older files are kept as a record of earlier versions.

- `sbom-v2.1.cyclonedx.json`: v2.1, the latest. CycloneDX 1.5, generated with `npm sbom --sbom-format cyclonedx --sbom-type application`.
- `sbom-v2.cyclonedx.json`: v2.0.0 (previous release). CycloneDX 1.5.
- `sbom.json`: the first SBOM, made with Syft on 2026-11-18, before v2.0.0. It lists the production npm packages, the GitHub Actions used at that time, and one binary (windows-kill).

When the dependencies change for a new release, add a new `sbom-v<version>.cyclonedx.json` file instead of replacing an older one.