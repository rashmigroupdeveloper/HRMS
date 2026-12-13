# Approval queues · 13 December 2026

Local Chromium with simulated RPC responses. No database calls, decisions, exports or delegation changes.

- Compared the original and revised waiting screens at 1440 and 390 px, holding the request list before displaying five synthetic requests. Both rows of scrolling tabs originally hid options on phones. The new queue picker and type filter fit.
- Selected Leave and waited for the route update. Two requests remained. Overdue narrowed these to one. Searching for the other employee showed the filtered empty state. Clear filters restored five. Searching an employee code found one.
- Switched to My requests. All five returned. Opened All pending and Held with simulated administrative grants. On desktop opened Decided by me and selected Held through More views.
- In self-service opened the My requests link with kind=LEAVE. Two rows appeared. No All pending or Held option appeared. A direct override link fell back to Waiting for me. Switching queues cleared the type selection.
- Checked 320 px for horizontal overflow. Dates wrap on narrow screens. The list remained within the viewport.

This run tests navigation and filtering. It does not verify backend authorization or approval execution.
