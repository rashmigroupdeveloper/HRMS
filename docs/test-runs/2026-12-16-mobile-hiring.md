# Mobile hiring, attendance and equipment · 16 December 2026

## Scope

Local Expo web preview on port 8097, Chromium touch emulation with fictional data.
Reviewed 390 px and 1440 px screenshots before and after the workspace, candidate, calendar
and equipment changes. The wide preview keeps the mobile column centred. No real email, candidate,
sign-off, document, medical record, punch or employee was created.

## Journeys

- In sample mode selected People operations and added a candidate. Entered contact details,
  chose a vacancy and designation, filled annual pay and dates and reviewed the draft. Simulated
  approvals, LOI issue and acceptance, offer and acceptance and file verification. Selected Non-sales,
  confirmed no tasks and completed joining. The first pass exposed a sample-only status mismatch
  that hid the final form. Corrected it and repeated through the employee receipt.
- Intercepted API responses in the signed-in interface. Observer could inspect the record without a
  submission action. Recruiter created and edited a draft, submitted the chosen LOI template and
  proposed manager with the candidate revision, refreshed after simulated approval, sent the LOI,
  refreshed after simulated online acceptance and sent a distinct formal template. Checked photo
  preview, verification, joining task ownership and exactly one employee creation. A raw image
  fixture failed to open because oRPC transports a multipart envelope. Repeated successfully with
  a real multipart fixture. Tested the native envelope reader separately using a FileReader test
  double with JPEG, PNG and PDF media types, binary equality and malformed input.
- Intercepted a hiring Inbox review. Selected confirmed pay, expanded the monthly breakdown,
  approved and confirmed. The client sent one recruitment decision with the reviewed stage and ID.
- Compared full leave, mixed days and missing punches. Opened 8 December and checked first-half
  presence, second-half leave and four worked hours. Selected the laptop, monitor and returned
  phone. Reviewed each illustration and receipt at both widths.

## Limits

The fixtures exercise client behaviour and request shapes. They do not establish real session,
candidate OTP, mail delivery, physical-device PDF rendering, file picker operation, interrupted
uploads or frame timing. Recheck those in signed native builds with authorised test accounts.

## Onboarding editors follow-up · 16 December

Used the local development preview with fictional sample records. Reviewed phone and wide stills
at 390 and 1440 px. Tightened the section list and grouped vacancy search with its filters.

- Recorded a vacancy, selected the legal placement and manager, reviewed pay, closed and reopened
  the vacancy and launched a candidate draft from it.
- Saved and reopened a personal correction. Copied a permanent address into the present entry and
  saved the section. Started an employment check, verified a failed result required remarks and
  confirmed a clear result.
- Reassigned an open task, completed a task with a note and reopened it.

The sample runs exercise navigation and local changes only. Authenticated writes, consent upload,
doctor’s reports, custom end dates, conflict handling and native frame timing still need device or
integration coverage. No builds or recordings in this follow-up.

## Appearance, workspaces and hiring decisions

Reviewed before and after stills at 390 and 1440 px in the development preview. Used fictional
records for these journeys and intercepted the signed-in RPCs for permission and payload checks.

- Previewed Iris across widths, switched to People operations and edited an approval path.
  Signed off two sample reviews together. Confirmed that a read-only role could not edit rules,
  duplicate final hiring roles were blocked and a valid four-step chain was submitted.
- Changed a review revision before confirmation and verified no batch was submitted. On fresh
  data the request contained the selected ID and stage, with the correct active role.
- Used the calendar shortcut, balanced a ₹50,000 monthly sample split, opened joining and changed
  vacancy seats. Created a vacancy from Placement and checked it was selected on return and
  the contact name survived. No second candidate draft was needed.
- Verified deductions were excluded from the salary picker. For ₹584,000 annual fixed pay,
  ₹48,666.66 was blocked and ₹48,666.67 passed. The confirmed split of ₹50,000 was sent separately.

No live writes, email, native builds or video. Physical-device motion, native blur and authenticated
end-to-end delivery remain unverified.

A simulated touch swipe centred Apricot. Apricot and Sky each stayed selected across a
390 → 1440 → 390 px resize before applying Sky.

## ESS dock follow-up

Used the web development preview with fictional data. Compared Home and More at 390 and
1440 px before and after, including the contrast of the clipped icon and label layers during a drag.
The four controls also fit at 320 px. No builds or recordings.

- Dragged from More to Team, returned to More and checked that the service search field returned
  to y = 205 px. Reselecting More restored the field to y = 595 px at the top of the list.
- Cancelled a drag from More towards Home and stayed on More. Switched in both directions by
  dragging the dock at 390 and 1440 px. Repeated fast taps ending on More at both widths.
- Checked selection of all four tabs with reduced motion. Tested a narrow-screen reversal
  between Team and Inbox followed by More, Home, More at 320 px.
- The narrow run logged a refused network resource during startup. The sample journey passed.
  No authenticated data, native haptics or physical-device frame times were tested.

## Daily ESS journeys

Reviewed stills of Home, Attendance, Leave and More before and after on the 390 px and 1440 px
Chromium development preview. No builds, recordings or live requests were submitted to HRMS.

- Slid from Tuesday to Friday on Home and verified the pending leave label. Slid from Calendar to Week,
  returned, highlighted leave dates, cleared the filter and checked 8 December showed second-half leave.
- Opened Earned leave, selected dates across December and January and then selected 16–19 December.
  Preview showed four sample days. Edited it to a single second half, confirmed the sample request
  and verified its half-day receipt.
- Edited the second shortcut, searched for Equipment, placed and saved it. Opened Equipment from
  Home and checked the updated row on return.
- In a separate intercepted RPC run, a missing reason prevented preview. A simulated policy refusal
  prevented submission. A successful first-half preview was followed by a single matching application
  with the expected leave type, dates, half flags and reason.
- The sample startup logged a refused connection. Signed-in requests used simulated responses.
  Physical haptics, native gestures, actual HRMS policy results and delivery were outside these checks.

### Employee wallet, My Day and LOI desk

- Reviewed still previews at 390 and 1440 px in the local Expo web client using fictional data. No builds or videos.
- Opened My Day, chose a three-day break and checked the 26 December leave preset. Command search also
  prepared 16 December for “Apply leave tomorrow” and opened Attendance → Review for missing punches.
- Revealed pay, inspected overtime, switched months, opened loan balances and found October by search.
  Filtered Documents by Identity and PAN, opened the file and explored a previous role in Career.
  Located the laptop through command search, revealed its sample serial and changed to Monitor.
- Switched the briefing to Hindi, inspected payroll help and opened shortcut editing from Preferences in More.
- Chose an approved Design engineer vacancy and opened candidate contact details. In a separate sample
  walkthrough, submitted Aria Paul for review, simulated approvals, sent the sample LOI and confirmed
  simulated acceptance. No email, live hiring changes or real approvals.
- The configured PostgreSQL 14 test database failed migration 20261215140000_punch_per_machine at NULLS
  NOT DISTINCT (P3018). No migration repair attempted. Reran tests/data-access-exit-assets.test.ts against
  an isolated PostgreSQL 17 cluster. All six passed, including assignment ownership and closed-asset masking.
- Device widget, reminder, signing, privacy on the lock screen, actual frame pacing and authenticated
  end-to-end operation remain unverified.

### Wallet motion and device preferences

- Reviewed phone (390 px) and desktop (1440 px) stills before and after the wallet, attendance,
  leave, team and inbox changes. Used the local Expo web preview with Chromium touch emulation.
- Swiped November → October → September → October and tapped November. Checked manual masking and
  concealment on card change. A separate mocked nine-month payroll response included a pending slip.
  Opened it, navigated past it and chose March. Initially found horizontally clipped pay text.
  Isolated the illustration and repeated the scenario, checked the amount's alignment and waited
  15.6 seconds for automatic masking. Passed.
- Mocked two employee sign-ins and verified independent Hindi settings, then reloaded and signed
  back in. Verified the first employee's Iris selection and Equipment shortcut were restored.
- Used the attendance dial to open a split day, filtered leave dates and visited Week. Opened
  pending leave applications and changed leave type. Filtered team by status and direct reports,
  opened a member calendar and switched inbox views through the envelope before opening a request.
- No production employee data or writes. Native file storage, device frame pacing, lock-screen
  behaviour and haptics need device checks. No builds or videos.

### ESS wallet and navigation follow-up · 16–17 December 2026

- Reviewed stills of the mobile web preview at 390 and 1440 px. Used fictional records.
  The touch test checked the outgoing and incoming cards during a drag, cancellation,
  swipes in both directions, direct month selection, reveal from Pay insights and timed masking.
- Cold web playback initially missed the first reveal when a subsequent hide interrupted
  media loading. After decoding the clips ahead of time, the rerun recorded eight expected
  Web Audio source starts in a running context. Cancellation, automatic masking and muted
  actions added no starts. Re-enabling sound restored playback.
- Mocked records covered an unavailable month and navigating a long rail to March.
  The broader mocked run timed out on a later reload. It did not verify a live sign-in.
- Checked Home shortcuts, shift countdown, appearance selection, More scroll restoration,
  workplace return, rapid dock changes and reduced motion in the web preview.
- No builds or video. Web checks cannot confirm speaker quality, audio focus, silent mode,
  haptics, native gesture latency or frame pacing.

### Payslip handoff · 17 December 2026

- In the sample web preview, retained references to the incoming card's take-home label and
  the masked Pay insights control during two forward swipes and one reverse swipe. Before the
  change both elements disconnected on all three selections. After the change they remained
  connected on all three. Cancelling discarded only the preview and produced no sound.
- Compared 390 px and 1440 px stills and a 390 px drag still. Checked direct month selection,
  timed masking, mute and re-enable. All eight expected audio starts occurred.
- This verifies continuity in the browser. Native compositing and frame pacing remain unmeasured.

### Home scenery · 17 December 2026

- Reviewed 390 px and 1440 px stills with fictional data. Dragged through all eight tints
  including the wrap between Lime and Marigold. The dock and calendar selected day matched
  during the drag, at rest and after cancellation. The My Day control stayed mounted.
- Reversed a drag before release, opened and collapsed My Day, opened the Leave summary
  and returned. Checked the Appearance selection after swiping and confirmed that reduced
  motion keeps the original tint until release.
- Browser touch emulation only. Native frame pacing and haptics require device verification.

### Continuous Home landscape · 17 December 2026

- Replaced overlapping mid-drag scenery with adjacent terrain and one sky. Reviewed the
  midpoint of each of the eight joins, and Home at 390 px and 1440 px before and after.
  The greeting moves out of the way during the pan and returns when it settles.
- In the web preview with sample data, completed a circuit of all eight appearances,
  cancelled a drag and reversed direction. Confirmed intermediate and settled colours
  matched between the selected calendar day and the dock. My Day remained mounted.
  Checked reduced motion, the Appearance selection and opening and closing Leave.
- No builds or recordings. Native timing remains unmeasured.

The continuous side-by-side landscape and the finger-following colour blend were taken back the same
day. Home swipe again nudges the current scene and changes the tint on release. The dots stay off
the scenery, and Appearance stays.
