# Mobile Home: wide layout and pop-up landscape (2026-12-23)

Web export of `mobile/` in desktop Chrome, sample data. No simulator, emulator or real device was used.

| Checked | Result |
|---|---|
| Home at 320, 390, 768, 1024, 1440 wide and 844 x 390 | Fits; two columns from 700; no sideways scroll at 768 (the width measured) |
| All eight landscapes at 390 and 1024 | Drawn without stretching; greeting readable |
| Book mode at 390 and 1024 | Tap and header button work; all eight seen standing (before the left-hand trees were lowered) |
| Growing the window from 600 to 900 | The book stands up, then opens into the panorama |
| Swipe to change tint | The old scene folds down and the new one stands up |
| Reduced motion | Still scene, instant book |
| Leave, Team, Profile, Appearance at a wide size; choosing a day | Open and work, centred at 600 (Appearance 540) |
| Sign-in and loading skeleton at 390, 1024 and 844 x 390 | Checked with made-up server replies |

Found and fixed: trees and palms behind the greeting on wide screens; a swipe in the browser also toggled the book;
the greeting was unreadable on a phone held sideways (it now sits beside the logo); balloons behind the header buttons.

Not checked: native frame rate, hinge, rotation on a device, screen readers, large system text, live records.

## Second run: every page on Duo, foldables and tablets (same day)

Web export in desktop Chrome, sample data. This replaces "two columns from 700" and "centred at 600" above.

| Checked | Result |
|---|---|
| iPhone Duo sizes: inner 669 x 951 and 951 x 669 (Home, Team, Inbox, More, Leave, Payslips, Attendance, Documents, Profile), outer 466 x 678 | Two columns inside, one outside |
| Tablets 768 x 1024, 1024 x 768, 1440 x 900 (Home, and Team or Inbox with an item open) | Two columns |
| Phones 390 x 844, 320 x 640 (Home, Team), 844 x 390 (same, with a person open) | One column; two when held sideways |
| 466 to 669 and back with a person on the Week tab, a half-typed rejection note, and a leave form with dates and reason | All kept |
| Side tab bar at 951 x 669: tap and drag | Moves to the right tab |
| Closing the right half; reduced motion | Work |

Found and fixed: Duo's inner screen fell below the old 700 limit and got the phone layout; Home showed through the empty
right half; the side tab bar overlapped the right column by 2 points;
the standing book sat behind the greeting on Duo.

Not checked: any real device or simulator, the hinge, half-folded postures, native frame rate, screen readers.

## Third run: landscapes redrawn and set in motion (same day)

Apricot, Rose, Lagoon, Jade and Lime were recomposed around the part a phone shows. Web export in desktop Chrome.

| Checked | Result |
|---|---|
| All eight at 390 and 1024; Apricot, Rose, Lagoon, Jade, Lime and Marigold looked at closely | Main subject in view on a phone; greeting readable |
| Three frames, about a second apart, at 669 x 951 (all but Marigold and Sky looked at) | Moving parts move |
| All eight as a standing book at 669 x 951 | Stand clear of the greeting |
| Frame rate at 669 x 951, two seconds each | About 60 a second in desktop Chrome; says nothing about a phone |
| Reduced motion at 390 | Marigold: two pictures 1.2 seconds apart are identical |

Found and fixed: at 951 x 669 the left-hand palm, cactus, blossom trees and pines touched the name; they are shorter now.

## Fourth run: motion on every other page, Vacancies and Onboarding (same day)

Shared motion in `mobile/Motion.tsx`: panels unfold by height, rows arrive in turn, figures roll, chevrons turn, and a
finished action gets a tick. Web export in desktop Chrome, sample data. Film strips are the browser's own frames.

| Checked | Result |
|---|---|
| HR desk, Vacancies, new vacancy, joining tasks, hiring, five candidates, add candidate at 390, 669 x 951, 951 x 669 | Open without page errors |
| Film strips at 390: open and close a vacancy, openings counter, calendar, next step, open and finish a task, send an LOI, join a candidate, My Day, Team, Directory, approve a request | Play as designed |
| Five quick taps on a vacancy | Ends open, as it should |
| Folding 390 > 669 > 951 > 390 while a calendar opens | Typed title kept, calendar still open |
| Reduced motion at 390: seven of the same steps | One to three frames each: no travel |
| Frame rate at 390: switch workspace, open Vacancies, unfold a card | About 60 a second in desktop Chrome, at most one slow frame; says nothing about a phone |
| Self-service pages at Duo sizes | No layout change |

Found and fixed: after a request was decided, Approvals stayed about 70 points to the left (older than this run);
sending an LOI blanked the whole candidate for a moment; the task list would have flashed its skeleton after each task.

Not checked: any real device, live records, screen readers, a vacancy with more than 12 openings, bulk sign-off,
background checks, approval rules, salary breakdown and leave submission in motion.

## Fifth run: the new motion on Duo, tablets and flip phones (same day)

Web export in desktop Chrome, sample data. Flip and tablet sizes are typical ones, not named models.

| Checked | Result |
|---|---|
| Duo 669 x 951, 951 x 669, 466 x 678: the HR film strips of the fourth run | Play in both columns; five quick taps end open |
| Duo 669 x 951 and 951 x 669: My Day, approve, Team, Directory, add candidate; folding with a calendar open | Work; typed title kept |
| Frame rate at the two inner sizes | About 60 a second; up to four slow frames when switching workspace at 951 x 669; says nothing about a device |
| HR desk walk at 384 x 412, 412 x 1004, 360 x 748, 768 x 1024, 1024 x 768, 884 x 1104, 1280 x 800 | Every step opens, no page errors |
| Home, Team, Inbox, More, Leave at 384 x 412, 412 x 1004, 884 x 1104, 1280 x 800 | Fit, no overlap except the one below |

Found and fixed: on a flip phone's cover (384 x 412) the tab bar covered the punch times on Home; the sky is lower there.

Not checked: any real device or simulator, the hinge, half-folded postures, a cover screen's camera cut-out.

## Sixth run: using both halves (same day)

Web export in desktop Chrome, sample data.

| Checked | Result |
|---|---|
| 951 x 669 and 669 x 951: Team | Today's arrivals and who is away beside the list; a person there opens |
| Same sizes: Approvals | The first request opens by itself; closed, it stays closed; after the last decision the half says none is open |
| Same sizes: HR candidates | List stays on the left; tapping another candidate changes the right half |
| Same sizes: Add candidate | The offer fills in as typed; pay is marked within or above the approved range |
| 951, 669, 884 and 1280 wide: joining date edited, then another candidate tapped | Asks "Discard changes?" first; the question stays through 390 and back |
| 669 x 951 with reduced motion | Same pages open |
| 390 x 844 | One column, no request opened by itself |

Not checked: any real device, live records, opening the next request after a decision (the sample has only one).

## Seventh run: one landscape across the fold (same day)

The user found the picture inside the right half looked pasted on. It is gone; one landscape now runs behind both halves.

| Checked | Result |
|---|---|
| 951 x 669 and 669 x 951: Team, a team member, Approvals, More, Documents, Leave, Attendance, Payslips | Landscape centred on the fold; both halves start on the same line |
| 1280 x 800, 844 x 390 | Same layout; a phone on its side has no landscape, to save height |
| 390 x 844: Team, More, Documents | One column, as before |
| 951 > 466 > 951 with a document open | Stays open |
| Marigold and Apricot | Titles readable; the other six colours not looked at |

Found and fixed: a request that Approvals opened by itself could still be open after going to More; a document's status was
dark on a dark card.

## Eighth run: HR pages, Leave, Documents, equal halves (same day)

| Checked | Result |
|---|---|
| 951 x 669, 669 x 951, 1280 x 800: workspace picker, HR desk, candidate, vacancies, joining tasks, add candidate | The shared landscape runs across the fold |
| Same sizes: Leave | Break ideas under Applications; choosing one, then a balance, fills in its dates |
| Same sizes: Documents | A page fills the right half; the sample has no file, so reading a real one there is not checked |
| 951 x 669: Home, Team, More | Tab bar at the bottom, both halves equally wide |
| 844 x 390 | Tab bar still on the right edge, no landscape |
| 390 x 844: Home, Documents, Leave, HR desk, candidate, vacancies | One column, as before |

Type-check: no errors in `mobile/`. Errors in `backend/` (`chosenHodId`, `headerX`) come from a generated Prisma client older
than the schema.

## Ninth run: signed in, with real volume (2026-12-24)

Dev web bundle in desktop Chrome against the API, on a throwaway copy of the local database (dropped afterwards; `hrms_new` was
not changed). In the copy: 50 leave and on-duty requests for one manager raised through the services, 40 joining tasks, 39
vacancies, a four-page made-up PDF.

| Checked | Result |
|---|---|
| 951 x 669: Approvals with 50 requests | All listed; after a decision the next request opens by itself |
| 390 x 844: Approvals | A decision returns to the list, count updated |
| 951 x 669, 669 x 951: PDF | Reads inside the right half; on 390 x 844 it opens over the page |
| Same wide sizes: Vacancies, Joining tasks | List on the left, the first item open on the right |
| 951 x 669: a task marked done | The next task opens |
| 669 x 951: unsaved task note, then another task tapped | Asks "Discard task changes?" |
| 951 x 669: scrolling either half | Both rise together over the landscape |
| Profile, and long titles and names | Fit at 951, 669 and 390 |
| Sample data at 951, 669, 390, 1280 and 844 wide | Every changed page opens, no page errors |

Found and fixed: Approve was 2,665 px down on 951 x 669 and 3,680 px on 390 x 844, below raw record fields and nine lines for
each colleague away. It is now at 446 and 417 px. The page also did not say at the top who was asking.

Not checked: any real device, a hiring review or pay run signed in, send back and reject signed in, reduced motion for the
new scroll movement.

## Tenth run: Directory, widgets, sounds, full numbers (2026-12-24)

Reported from the installed APK. Checked in desktop Chrome with sample data, and in the exported Android bundle.

| Checked | Result |
|---|---|
| Directory at 390, 669, 951 wide: open a colleague, reporting structure, move to another person, back | Works; no button under 44 px |
| Records: PAN, UAN, bank account | The full number shows and hides again |
| Preferences | No Hindi, sound or widget switch |
| Payslips: reveal and hide | Both sounds play; no mute button |
| Android bundle | Has both widgets and all eight landscapes |
| Widget layouts in the widget engine of the APK | Render with supported elements only; the picture is an approximation |
| Vacancy form and joining-task note half typed, then folded and unfolded (390, 669, 951) | Text kept |

| Bug | Cause | Fixed in |
|---|---|---|
| Directory's arrow did nothing | A phone gives a child of a zero-height box no height, so `Unfold` never opened | `Motion.tsx` |
| The widget never showed anything | The browser stand-in `Glance.ts` was bundled instead of `Glance.android.tsx` | renamed `Glance.tsx` |
| Only the last 4 digits were shown | The app never asked the server for the full number | `Profile.tsx` |
| Folding lost a half-typed vacancy (since the ninth run) | The wide and phone pages were separate trees | `Vacancies.tsx`, `JoiningTasks.tsx`, `Roles.tsx` |

Not checked: any real phone or home screen, how the sounds sound, a full number read from the live server, iOS.

## Eleventh run: the widgets, second look (2026-12-24)

| Checked | Result |
|---|---|
| Each tap address (attendance, missed punches, leave, inbox, holidays) in desktop Chrome, sample data | Opens its page; an unknown name does nothing |
| Generated Android files | Both widgets redraw every 30 minutes (before: never) |
| Layouts at 14:30, after the shift, the next morning, signed out | Shift bar right; the next morning they say "Open to update" instead of the old status |

Not checked: a real home screen, and a tap while the app is closed or signed out on a phone.

## Twelfth run: new punches in the background (2026-12-24)

The job run in Node with a stand-in server and phone storage; not on a phone.

| Case | Result |
|---|---|
| A new punch, then a punch out | Widget status and times change; leave, requests and holiday stay |
| No connection | The last update stays |
| Session ended, or another employee's session | "Sign in to update" once; no attendance shown |
| Signed out, or the app opened, while the job was reading | Its older answer is dropped |
| Android bundle and generated files | The job is in the bundle; both widgets redraw every 30 minutes |

Not checked: a real punch on a real phone, how often Android really runs it, iOS.

## Thirteenth run: the reload loop and the sign-in screen (2026-12-24)

Desktop Chrome with a stand-in server; not on a phone.

| Case | Result |
|---|---|
| Signed in and left alone; ten short pauses | No reload; Home stays |
| Away 1 minute, with and without a connection | Read again once behind Home; Home stays |
| Away 6 minutes | Starts again from Home |
| App closed and opened | Still signed in |
| Session ended | Sign-in screen, saying so |
| Opened with no connection | Sign-in screen, saying so |
| Sign-in at 390, 669 and 951 wide, and 360 x 430 (keyboard open) | Both fields and Sign in visible |

| Bug | Likely cause | Fixed in |
|---|---|---|
| Endless reload after sign-in | Every return to the app rebuilt Home, and with the shift-end reminder on, Home asked Android for the notification permission, which itself pauses and resumes the app | `Live.tsx`, `Personal.tsx` |

Not checked: the loop on a real phone before or after, a real keyboard, iOS.
