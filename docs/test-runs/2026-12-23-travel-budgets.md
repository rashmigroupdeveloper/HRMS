# Travel budgets and approvals, 2026-12-23

## Browser checks

The browser used a separate HRMS instance connected to the local test database. Employees, the itinerary, amounts and
attachment were synthetic. Screenshots were captured at 1440 px and 390 px.

| Flow | Result |
| --- | --- |
| Employee signs in and opens My travel budgets | The register and its loading skeleton render at both widths. |
| Create a domestic trip to Pune with two hotel nights and meals | The form calculates the INR estimate and advance limit. |
| Attach a PDF and submit | The register shows the budget in approval. |
| Reporting manager opens the approval | It shows the itinerary, cost breakdown, supporting document and route. |
| Download, adjust the hotel rate and approve | The file keeps its filename, the reviewed rate saves, and the register shows Approved. |

The focused backend tests cover legal-placement scope, concurrent overlap, policy limits, regional routing, current-step
authority, amount changes, send-back, resubmission, approved amendments and atomic batch rollback.

The additive Travel Budget migration was applied to the local development database. Production activation requires
verified employee travel levels and configured reviewers. SEA monthly rollups remain part of the EMS parity backlog.

The combined Travel Budget and Approval Override test rerun passed all nine tests after the shared handler was
registered in the worker and test harness. Two leave failures from the full run reproduced on the original
repository revision with the same test database. The full run also picked up two travel-related failures while
the implementation was changing. The final targeted rerun passed both affected areas.
