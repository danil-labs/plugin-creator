---
name: workspace-ops
description: Standard operating checklist for reviewing CRM pipeline stages before updating a deal.
---

# Pipeline hygiene and deal updates

1. Call `deals_search` first to confirm the current deal stage and owner.
2. Never move a deal directly to `won` or `lost` without verifying the customer confirmation in the task brief.
3. Call `deal_stage_update` with the exact `deal_id` and target `stage`, then summarize the transition concisely.
