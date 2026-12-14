# History Orbit Design System

## 0. Research Log
Reviewed 2026-11-30 with the available `sites:sites` design guidance. No dedicated product-design skill was available. References were used as principles rather than copied: earth.nullschool for a globe-first surface and deferred controls, Linear for compact hierarchy, NASA Eyes and Worldview for quiet spatial navigation and time controls, and Globe.GL for technical marker/arc expression.
The chosen direction is **Minimal Geographic Workspace**: a quiet observatory with three persistent workspaces—탐색, 분석, 보안—and a separate share action.

## 1. Atmosphere & Identity
A quiet geographic observatory. A large textured earth is the visual anchor. Warm white text, midnight surfaces and cyan routes distinguish data from controls. No decorative marketing metrics.

## 2. Color
Dark: background #080e18, panel #101a28, elevated #172436, text #ecf2fa, secondary #a5b8d0, border #2a3b50, accent #63dbd4, accent ink #062c30, warning #f5cb82, error #ff9f9f.
Light: background #edf2f7, panel #ffffff, elevated #e1eaf3, text #142338, secondary #435c76, border #c3d0df, accent #126d71, accent ink #ffffff, warning #80500c, error #a62633.
Globe canvas stays midnight for readable markers in both themes; cyan current path, amber current point, muted blue additional locations.

## 3. Typography
System sans-serif stack with Korean fallback. No remote font request.
Display 48px/1.15 weight 650; h1 32px/1.2 weight 650; h2 24px/1.3 weight 600; h3 20px/1.4; body 16px/1.6; small 14px/1.5; metadata 12px/1.5. Tabular numerals in statistics and time controls.

## 4. Spacing & Layout
4px base: 4, 8, 12, 16, 24, 32, 48, 64px. Controls minimum 44px. Radius 6px controls, 12px panels. Neutral one-pixel borders; no accent edge stripes.
Layout: the top bar owns `탐색 | 분석 | 보안`; the share action remains independent. Workspace switching uses mounted views so imported records, lookup results, filters, exclusions and Safe Browsing cache survive. Leaving 탐색 pauses playback but does not reset it.
탐색 is a viewport-like globe surface with compact playback beneath it. Site, filters and geographic caveats move into a contextual desktop drawer/mobile bottom sheet. GeoIP consent lives in a native modal.
분석 begins with four metrics and an overview, then uses `개요 | 패턴 | 기간 비교` to avoid exposing every chart and table at once. 보안 begins with one four-value summary; local URL rows and Google results are opt-in details.
Sharing uses the implemented native dialog with compressed URL restore, QR PNG and summary PNG. The dialog owns its scroll; it does not introduce a page or serialize raw URLs, IPs or tokens.
Measured baseline at 1440×1000 was 5,026 px document height and 8,760 px at 390×844. The redesigned 탐색 state is approximately 1,100 px in both conditions without horizontal overflow.

Layout: Analytics - keep summary first and reveal detail on demand -> stack (https://github.com/changeroa/StyleGallery/blob/main/patterns/stacking/stack.md); scroll owner: document; anti-patterns: nested vertical scrolling, duplicated metrics across tabs, remounting a tab to hide it.
Layout: comparison detail - preserve all values when columns no longer fit -> card-grid (https://github.com/changeroa/StyleGallery/blob/main/patterns/grid-repetition/card-grid.md); scroll owner: document; anti-patterns: separate mobile calculations, unreadably compressed columns, horizontal scrolling of ordinary comparison rows.
Layout: consent - keep the existing native bounded dialog and readable action cluster; scroll owner: .consent-dialog; anti-patterns: hidden recipients/data at acceptance, a second consent state shared by different services, buttons outside the viewport.

## 5. Components and screen briefs
Button: primary cyan, secondary neutral; same dimensions across hover, focus, disabled, pending. Input/select: tonal background, label always visible. Metrics: four-column definition list, two on mobile. Ranking: ordered rows with full-width selectable button and proportional bar. Dialog: native dialog with heading, close action, semantic inputs and bounded scrolling. Progress: native progress plus live text.
Initial primary action: JSON 선택. Priority: purpose, upload, privacy. Required: drop area, size/formats, demo, no-server statement.
Analysis primary action: 재생 after location lookup. Priority: globe, current visit, ranking. Required: consent, source label, progress/cancel/retry, periods, camera controls, timeline, all chart distributions, uncertainty.
Share primary action: 결과 공유. The header and security review open the same implemented dialog. It supports compressed URL creation/restoration, QR PNG, anonymous result PNG and malformed-link handling while excluding raw URL/IP/token data.
Empty/errors: clear readable error with retry or file action, no fabricated content.
Analytics refinement primary action: open the existing Patterns or Comparison tab for detail. Priorities: visit/site/location summary, five leading sites, representative hourly activity. Required: all existing ranking and country data, weekday/hour charts, session settings and detail, A/B ranges and all comparison values, filters, uncertainty and exact-value chart alternatives. Secondary lists, filters and technical methodology use native details. Open disclosures survive tab/workspace switching for the current analysis; a new analysis starts a fresh view. Comparison uses one semantic table and the same cells at every width, restyled as labelled rows when its container is at most 900px wide.

| Analytics / consent state | Visible content | Next action | External requests |
| --- | --- | --- | --- |
| Overview after local/demo load | Totals, location status, leading sites, hourly chart | Open detail or a tab | None |
| Detail opened or tab revisited | The same data and retained disclosure choice | Collapse or choose another tab | None |
| Empty filtered period | Zero counts and explicit no-observed-events state | Change filters | None |
| Initial external consent absent | Location and Safe Browsing purposes, every recipient/data disclosure, details and skip/accept actions | Allow both lookups once or continue locally | None before accept |
| Location consent absent after initial choice | Purpose, Google DNS hostname and GeoJS public-IP disclosure, details and Later/accept actions | Decide whether to allow lookup | None before accept |
| Location accepted / pending / failed | Existing progress, cancel and explicit retry states | Existing lookup actions | Existing consent-bound DNS/GeoIP only |
| Safe Browsing consent absent | Purpose, Google hash-prefix disclosure, details and optional key input | Cancel or accept-and-start | None before its own acceptance |
| Safe Browsing pending / failed / completed | Existing truthful status and result details | Cancel, retry, inspect or withdraw | Existing independently consented prefix lookup only |
Comparison primary action: 비교하기. Priorities: A/B ranges and scope, observed changes, distributions and site ranks. Required: 7/30/month/custom presets, coverage warnings, all/located country denominators, new/absent sites, neutral A/B globe-period links. Site/country choices apply; globe dates do not erase the independent A/B comparison.
Activity primary action: 세션 기준 적용. Priorities: observed events/switches/session fragments, time distributions, fragment and repeated-edge detail. Required: adjustable30minute default, hourly unique domains and switches, gap buckets, weekday/hour heatmap, session counts, dense hours, UTC late-night share. No attention, productivity, medical or network-volume claims.
Security primary action: 공유 전 검토. Priorities: inspected/detected/type counts, masked findings and filters, separately labelled analysis/share exclusions. Required: priority/caution/reference/none, safe site/day/masked preview, reversible per-order choices, pagination and unavailable state. No raw URL values, reveal mode, raw href/title, external scanner, or malicious-site diagnosis.
Integration primitives reuse existing native labelled controls, neutral borders, definition-list metrics, semantic tables/details and token colors. New panels and chart helpers use scoped styles. Lists paginate; charts retain text equivalents. Both themes and keyboard focus remain supported.
Future image export primary action: PNG 저장. Required: History Orbit, safe static globe illustration or explicitly disclosed summary fallback, UTC day-level data range, visit/site statistics, estimated country distribution and selected analysis values. Anonymous by default; names require explicit choice. Raw URL/query/title/IP/hostname/domain/exact visit times never enter the painter input.

## 6. Motion and geographic scale
160ms UI state changes; panels use native controls and restrained feedback. Automatic playback and seek arrive at normalized distance `0.40` (camera radius about 140 for globe radius 100) instead of `0.18`/118. Narrow canvases add aspect-fit distance so mobile never crops the destination context. Quintic acceleration/deceleration, exact rendered arrival, pause/resume, seek and manual ownership remain intact.
Default playback is 2×. The multiplier applies to both flight and observation, so the existing 2–3 second virtual dwell becomes about 1–1.5 seconds at the default while original timestamps and order remain unchanged.
Marker radii are projected from camera radius, globe radius, 40° FOV and canvas height to a target 3–7 px screen radius. Count-based differences and the selected +1 px emphasis remain. Projection updates are limited to 160 ms and a 10% camera-radius bucket to avoid rebuilding merged point geometry every frame. Canvas pauses off-screen and when the document is hidden.

## 7. Depth
Tonal separation and neutral borders. Glow belongs only to geographic markers and atmosphere as requested; no glow around controls.

## 8. Accessibility
Native keyboard controls, 44px targets, visible focus ring, aria-live progress/errors. Charts have text summaries. Canvas has equivalent location list and description. Both system theme and explicit dark/light control supported; default dark per brief.

## 9. Ideal state and gap ledger
New visitors choose local JSON or demo without network transmission. Imported history opens directly into 탐색 and presents one combined first-use dialog for GeoIP and Safe Browsing. Skipping it leaves local analysis available; later location and security actions retain their own focused consent and withdrawal controls.
Share is implemented and covered by URL/QR/PNG/restore tests. Remaining design work should preserve the three-workspace information architecture and avoid returning global analytics, security and technical caveats to one long document.
