---
name: Broadcast Slate
description: An Apple-disciplined coach surface paired with a dense professional video annotation workstation.
---

<!-- SEED: established with the user before implementation; re-run $impeccable document once there's code to capture the actual tokens and components. -->

# Design System: Broadcast Slate

## Overview

**Creative North Star: "The courtside control surface."** The product should feel like a broadcast replay desk reduced to the controls a coach or annotator actually needs. Coach surfaces use quiet, bright system materials and direct content; the Annotation workstation uses near-black editing surfaces, crisp track geometry and compact transport controls. Both worlds share precise state color, restrained radii and platform-native typography.

The signature is a continuous media rail: score, video, key points and analysis read as synchronized parts of one event rather than separate dashboard cards. Motion is critically damped and source-anchored. Dragged markers track the pointer 1:1; drawers materialize from their trigger and remain interruptible.

**Key Characteristics:**

- Content-first iPad screens under one graphite bar.
- A deep graphite PC workstation with one uninterrupted video/timeline composition.
- Signal colors reserved for transport and processing state.
- Dense lists and rails in place of explanatory cards.
- System typography with size-specific tracking and tabular numerals for time and score.

## Colors

The tokens live in `app/assets/css/tokens.css`, and nowhere else. Everything is graphite, white and gray; the match picture brings the colour. Only four things may be coloured: the home kit (`--home`), the away kit (`--away`), the ball (`--ball`) and what is on air (`--onair`). The director sets both kit colours; on the big screen they arrive with the cue, and the coach pages on the same computer take them over (`useMatchKits`). Other devices show the usual two.

**The Thin Colour Rule.** A kit colour is an edge, an underline, a bar or a route. It never fills a panel and is never text on paper (too little contrast).

**The Role Rule.** Components use role names, not the base colours: `--bg --surface --surface-2 --hover --text --text-2 --line --fill --on-fill --focus --good --bad --warn`. The same component then works on both grounds. Pages are light. The top bar, pictures, the court and everything that floats above a picture (popover, tooltip, select, dialog) carry the class `surface-dark`. The side sheet is `surface-light`. Portalled content sits under `<body>`, so the floating primitives set the class themselves.

**The One Hit Palette Rule.** A kind of hit has one colour on the court, the timeline, the lists and the overlay: `--hit-serve --hit-receive --hit-set --hit-attack --hit-block --hit-other`. None of them may look like one of the usual kit colours. Use `hitVar(key)` in styles and `hitColor(key)` on a canvas (`app/utils/hitColors.ts`).

**The State Has One Color Rule.** Green means "next" on the director's desk and red means "on air". Neither is used for anything else there.

## Typography

Figures, and all text on the big screen, use Archivo Variable (`--figures`), with Noto Sans TC for Chinese on the big screen. Coach and director pages keep the platform stack for text. A long name first gets narrower letters and only then smaller ones (`fitText`).

Sizes are `--text-xs` to `--text-score` (12 13 14 16 18 22 28 40 56 px) and weights 400, 600 and 700. Nothing on a coach page is smaller than 12px.

**The Measurement Type Rule.** Monospace is for time, frame, revision and track identifiers only, not for product personality.

## Big screen

The stage is always 1920x1080 and scaled to its window. There are three layers: the arena out of focus (`StageBackdrop`), one court in three dimensions (`StageCourt`) and the picture (`StageCurtain`).

- Nothing goes on air before it can play through. Until then the scene on screen stays, and the desk shows how far the clip is loaded.
- From a picture to a board the picture fades over the arena, which is always out of focus, and back again.
- From one picture to another a thin line draws the new picture over the old one.
- The match card stands on the footage of the match itself. There is no drawn court behind the boards.
- The team plates have a few fixed places. One set fades out and the next one comes; they never travel.
- The big screen decides when a replay starts and ends. The desk only asks and follows.
- The AI layers (`useAiLayers`) are drawn from the analysis on top of the clip, so they can be switched without starting it again.
- On a busy computer it leaves out parts step by step (`app/utils/stageLevel.ts`). Names, score and the point plate always stay.
- All of it uses the timing in `app/lib/stageMotion.ts`.

## Director's desk

Next is on the left in green, on air on the right in red, and the take button stands between them. With a big screen the desk plays no video: the picture on air is a small copy that it sends, and the desk makes the same move with it. Without one the right monitor is a rehearsal that plays everything as the audience would see it. The line at the bottom names what can go wrong (big screen, live delay, network, next clip, analysis) and opens the figures behind it.

## A match for the coach

- One page for the match (`live.vue`): the picture, how the set went, and every rally. A pick plays where the picture is; nobody is sent to another page to watch a rally. The live picture can be pulled back on its own line, and 回直播 returns to it.
- A rally is always one line (`WatchRallyList`): the score, how the point was made and by whom, and below it what the point is based on (`pointReasons`). Never 「推測」 or 「AI 判斷」 without the reason. The desk uses the same line.
- `WatchSetFlow` shows a set at a glance: up and down are the teams, long bars were won, short ones given away.
- `WatchScoreboard` is the only score of a coach page. A column opens its set.
- Rates are shown only from three decided hits on.

## The court in 3D

`drawBallCourt` is the only drawing of a ball in the air. The coach turns it by hand (`turnOrbit`, `zoomOrbit`), from 後方, 側面 or 俯視. On the big screen `followCamera` leans towards the ball and closes in where it lands; it depends only on the time of the picture. Without a measured ball the big screen shows no court.

## What an audience may read

Only figures from the score or from the hit that ended a rally (`audienceRows`). Rates and speeds stay with the coach. The ranking of scorers cannot be chosen until four of five winning hits have a name.

## Components

Build pages from `app/components/ui`. Do not write a new button, tab or row in a page.

| Component                                                          | Use                                                                                                                                                     |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UiButton`                                                         | `primary`, `secondary`, `ghost`, `danger`, `link`; `md` 44px, `lg` 48px; `to` makes it a link, `loading` blocks a second press. One primary per view.   |
| `UiIconButton`                                                     | A picture only, 44px. `label` is required; `pressed` for one that stays on.                                                                             |
| `UiTabs`                                                           | `variant="line"` for sections, sets and filters, `segment` for 2 to 4 modes. `as="filter"` when it narrows a list. Leave `count` out until it is known. |
| `UiRow`                                                            | One 56px line of a list: number, title, second line, figure. `edge` is the kit colour.                                                                  |
| `UiChip`                                                           | A short state, dot and word. `live` only for on air.                                                                                                    |
| `UiSwitch`                                                         | On or off, applied at once.                                                                                                                             |
| `UiSkeleton`                                                       | What is still loading, in the shape of what comes. It shows after 150 ms.                                                                               |
| `UiState`                                                          | Empty or failed. An error always has 重試; the raw message goes to the console.                                                                         |
| `UiAnimatedModal`, `UiSheet`, `UiPopover`, `UiSelect`, `UiTooltip` | Things that float. Flat, no blur.                                                                                                                       |
| `CourtFloor`                                                       | The only flat court, `horizontal` or `upright`. Its slot gives `point` (canonical position, never clamped) and `px` (screen pixels).                    |
| `MatchBar`                                                         | The bar of every match page: back, the three sections, the line, 導播台, more. Pages do not write their own.                                            |
| `MatchRow`                                                         | One match in the list. Every match has the same row; live is only a red dot and 直播中.                                                                 |
| `ConnectionStatus`                                                 | How the line is, in one word; a tap shows delay, speed, data time and 省流量.                                                                           |

What a coach chose (set, filter, player) lives in the address through `useMatchChoice`, so back, reload and the other sections keep it.

A match is called by its teams everywhere: `matchDisplay(match).label` gives 「Iran 對 Taipei」. The stored title is a second line at most.

Show data first, then an error, then loading: a failed refresh never takes away what is already on the page.

## Motion

Three durations and one press: `--t-fast` 140, `--t-base` 220, `--t-slow` 320, `--t-press` 90 ms, with `--ease-out` to arrive, `--ease-in` to leave and `--ease-move` for what travels across the page (the same curve as the big screen). Animate only `transform` and `opacity`; never blur. An effect must say something (a score that counts, a court that is drawn), plays once and is off with reduced motion.

## Touch and focus

Every control on a coach page is at least 44px high. The focus ring comes from `tokens.css` and is never removed; a component may only move it inwards.

## Layout

Coach screens use one top bar with the match title and the three sections, and give the rest to the content. Every page fits the viewport; only lists scroll. The director's desk sizes both monitors from the height of the window, so the take button is always visible.

The Annotation workstation uses a thin window-style toolbar, a video workspace with a fixed but resizable-feeling inspector, a transport row, buffer rail, editable timeline and compact command deck. No nested card grid is used inside the editor.

**The One Working Plane Rule.** Video, transport and timeline share a single aligned horizontal coordinate system wherever time is represented.

The annotation and control desks are made for a mouse and keep smaller controls and their own greys. `app.vue` sets `ui-tool` on `<html>` there, and `tokens.css` holds those values.

## Elevation & Depth

Content surfaces are primarily separated by tone and spacing. Annotation depth is tonal: video black, editor graphite, inspector charcoal and floating popovers one step lighter.

**The Chrome Floats, Content Does Not Rule.** Shadows belong to toolbars, drawers and transient surfaces; ordinary rows stay flat.

## Shapes

Corners are small: `--r1` 3px for cells, `--r2` 6px for controls and panels, `--r3` 10px for dialogs and sheets. Only dots and switches are round; there are no pills. Timeline masks stay low-radius so duration remains visually measurable.

## Do's and Don'ts

### Do:

- **Do** lead with score, video, time and actionable analysis.
- **Do** keep advanced overlay and connection detail one level deeper.
- **Do** make every selected marker, mask and mapping row visibly actionable.
- **Do** use direct Chinese product language such as「回合」「球員」「現場」.
- **Do** preserve server-authoritative time and external `court_pos` exactly.

### Don't:

- **Don't** show architecture, immutability, schema, revision or implementation explanations as ordinary product copy.
- **Don't** repeat page titles, subtitles or navigation destinations in the content body.
- **Don't** build the coach surface from equal-sized dashboard cards.
- **Don't** expose Annotation preferences in the coach PWA.
- **Don't** use glass, blur, gradients, colored glows or large empty headers.
- **Don't** write a colour, a size or a duration in a page; add or use a token.
