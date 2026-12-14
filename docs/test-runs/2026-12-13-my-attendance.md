# My attendance · 13 December 2026

Used local Chromium with synthetic employee data and intercepted API requests. No database writes or request submissions.

1. Compared desktop and phone layouts with the prior screen. The dotted chart competed with the calendar and a weekly off repeated the status with six empty fields.
2. Checked the new layout at 1440, 1024, 390 and 320 px. Document width matched each viewport. Phone layouts keep the totals visible and expand Daily hours on demand.
3. Selected the recorded absence from Review at 320 px and checked the day panel. Expanded Daily hours and selected a worked day. Confirmed the first punch time, then selected Today and checked the weekly-off artwork.
4. Switched to the previous month and back using Current month. Checked all 30 cycle dates returned. Selected a desktop workday and inspected first in, last out and recorded duration.
5. Reloaded a synthetic locked cycle with a missed punch. Selected the missed punch from Review, confirmed the locked message and checked that no day action buttons were available in this example.

An initial scheduled-day caption used an undefined variable. Corrected it and reran the checks above.

## Follow-up after the three screenshots

Reproduced a 26 November to 25 December cycle with zero worked hours, 15 absences and a weekly off selected. The original review shortcuts overflowed. Replaced them with one control for stepping through dates. Daily hours now appears only for cycles with worked time.

- Checked 1720, 1440, 1024, 390 and 320 px widths. Verified document widths and measured both request dialogs at each size. No horizontal overflow.
- Opened Review 15 days, moved back from the first flagged date and verified day 15 was selected. Opened and dismissed the regularization and shift-change dialogs without submitting.
- Switched to a locked cycle with worked time. Expanded Daily hours, selected a date, then navigated to a flagged date and checked the locked message.
