# Bandwidth multi-period proposal

Open [bandwidth-multi-period.html](bandwidth-multi-period.html). The selected Rate comparison design now supports multiple daily periods through From and Until fields. Add and remove up to five periods in the editor. The read-only timeline shows exact minute widths, including periods crossing midnight. The compact editor uses a single panel, inline controls and a read-only timeline. The duplicate schedule summary has been removed. Narrow layouts reduce spacing and input sizes. Theme and accent can be changed for review.

## Proposed behavior

The normal rate applies outside all scheduled periods. All periods apply the same scheduled rate during their windows. The normal and scheduled rates appear side by side on wider screens. Adjacent periods are allowed. Overlaps, equal start/end times and invalid rates are rejected. Zero means unlimited. The example uses UTC and stores local times in the configured application time zone in a production implementation.

## Backend implications

The current API supports one scheduled override. Multiple periods require a new schema and backend scheduler, validation of overnight overlaps, persistence and migration, API and backup compatibility tests. The payload preview is illustrative and has no connection to the application. The existing API cannot accept the proposed periods array.

JavaScript syntax and validation checks covered overnight ranges, overlap, adjacency, equal times and invalid rates. Browser visual and interaction QA remains to be completed.

