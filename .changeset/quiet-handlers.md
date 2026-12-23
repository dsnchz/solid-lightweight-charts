---
"@dschz/solid-lightweight-charts": patch
---

Fixed: two `STRICT_READ_UNTRACKED` warnings in development, repeated at every update of the data: one for any series with an `onSetData` handler, and one for a chart with a `Tooltip` whose data changes while the mouse is over it.
