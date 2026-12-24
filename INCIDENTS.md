# Incidents

## 1. Daily summary time-zone issue

**How I found it:** I inspected the summary date calculation and ran a
boundary test with the Node.js process set to UTC.

**Cause:** The start of the previous day was interpreted in the server's
local time zone. Under UTC, this excluded the first 5.5 hours of that IST day.

**Fix:** I explicitly added the IST offset to the start time and added tests
for the summary window and its boundary leads.

**Remaining uncertainty:** This confirms an early-morning omission under UTC;
it does not establish the cause of the reported late-night omission.

## 2. Leads today counter resets

**How I found it:** I inspected the stats endpoint and added a test with
a lead already stored in the database. The endpoint returned zero.

**Cause:** The counter was stored in the memory of each API instance.
Different instances had different counts, and a new instance started at zero.

**Fix:** The stats endpoint now counts leads in the database for the current
IST day. The new test failed before the fix and passed afterward.