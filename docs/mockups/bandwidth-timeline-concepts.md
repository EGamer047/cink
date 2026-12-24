# Bandwidth timeline concepts

Open [bandwidth-timeline-concepts.html](bandwidth-timeline-concepts.html). Four independent proposals use the daily timeline as their basis.

| Concept | Layout | Policy |
| --- | --- | --- |
| Daily window | Normal limit, schedule switch and compact timeline | Normal rate plus scheduled override |
| Schedule first | Window selection precedes the outside rate | Normal rate plus scheduled override |
| Rate comparison | Two rate cards above the timeline | Normal rate plus scheduled override |
| Single rate schedule | One scheduled limit and an unlimited outside status | Single rate during the window |

Drag across the timeline with a mouse or touch to replace the previous range. For touch and keyboard use Set start or Set end, then select a position on the timeline, or use the precise From and Until fields. From/Until also support overnight windows. All day selects the full day. The theme and accent selectors apply across all concepts. The example time zone is UTC; production should show the configured application time zone.

## API mapping

The existing schema stores rate_kib, scheduled_kib, start and end per job. For the first three concepts, rate_kib applies outside the window and scheduled_kib takes priority inside it. A zero rate is unlimited. An off schedule uses scheduled_kib=null and blank times.

The single-rate concept uses rate_kib=0 outside the window and scheduled_kib for the selected window. All-day mode in every concept uses the selected rate as rate_kib, scheduled_kib=null and blank times. Equal start/end times are rejected by the API. This conversion cannot retain a separate inactive normal rate in the persisted payload. Restoring a previous normal rate after reloading would require additional UI persistence or a schema change.

These are static proposals with live payload previews. They do not connect to Cink or modify jobs.
