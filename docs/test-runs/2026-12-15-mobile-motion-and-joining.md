# Mobile motion and joining · 15 December 2026

## Browser walkthrough

Ran the Expo client in headless Chromium. Compared the phone layout at 390 px and the centred mobile app at 1440 px before and after the changes. Inspected the candidate register and checklist with delayed data and with records loaded.

- Opened Leave and Payslips from the summary cards, Attendance from both the header and the weekly link, and all four shortcuts. Returned to Home between visits. Switched tabs and repeated navigation with reduced motion enabled.
- Opened the sample workspace from More and from the Home wordmark. Chose People operations and opened Maya Roy from accepted offers.
- Selected Non-sales and used Back. Cancelled the discard prompt. Confirmed no tasks, reviewed the sample, completed joining, and found the candidate in Joined.
- Opened All joining tasks. Confirmed completion of Issue access card and found it in Done. Returned to self-service.
- Reviewed the success screen and task list again at both sizes after moving receipt copy clear of the landscape and reducing emphasis on repeated task actions.

## Fictional signed-in responses

Intercepted mobile RPC requests in Chromium. The view-only role could see a candidate and checklist but had no joining form. A separate role without Onboarding access saw the restriction. The editor saw the form for a matching company, plant and department. Changed document visibility while editing, returned, selected the task owner and submitted once. Checked the role header, candidate ID, Sales choice, joining and probation dates, appointment template and assignee in the submitted request. No employee, email or live candidate change was made by this walkthrough.

## Regression environment

The configured PostgreSQL 14 test database could not apply the existing per-machine punch migration. Restored its original unique index from the attendance migration and marked the failed attempt rolled back. Ran the complete suite on an isolated local PostgreSQL 17 test database. All 799 tests passed in 143 files. Stopped the isolated server.

The browser preview uses the web animation driver. Physical iOS and Android frame pacing, touch gestures, haptics, live HR credentials and actual letter delivery remain unverified.
