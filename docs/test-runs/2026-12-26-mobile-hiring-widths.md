# Mobile hiring at phone, fold and duo widths - 2026-12-26

Expo web build, sample data, Chrome, reduced motion. No real device and no signed-in records.

Sizes: 320x640, 360x800, 390x844, 430x932, 466x678 (Duo outer), 669x951 and 951x669 (Duo inner), 768x1024, 844x390.

| Step | Result |
|---|---|
| Workspace, vacancies, record vacancy (first step), add candidate (first two steps), candidate, close, joining tasks, sign-off at all nine sizes | No sideways overflow, clipped text or small touch targets found by the measuring script |
| Type in add candidate (4 steps), record vacancy (first 2 steps), joining checklist, close reason; then resize through seven sizes | Typed values kept every time |
| Create the candidate, then withdraw another with a reason | Draft added to the list; the withdrawn one leaves the active list |

## Found and fixed

- Confirm dialogs lay across the fold on wide screens. They now sit in the right half.
- The four-step tracker broke into two rows at 320 and in a Duo half. It now stays on one row there.
- A long surname broke inside the word beside the artwork (sample screens).
- A name without a middle name showed two spaces.

## Not tested

- A real hinge, keyboard, date picker or file picker.
- The vacancy form's last two steps, and saving a vacancy.
- Every signed-in action, including Accepted on paper and closing against the server.
