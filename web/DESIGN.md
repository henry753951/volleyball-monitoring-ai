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

The tokens live in `app/assets/css/main.css`. Everything is graphite, white and gray; the match picture brings the colour. Only four things may be coloured: the home kit (`--home`), the away kit (`--away`), the ball (`--ball`) and what is on air (`--onair`). The director sets both kit colours; on the big screen they arrive with the cue.

**The Thin Colour Rule.** A kit colour is an edge, an underline, a bar or a route. It never fills a panel; at most it fades out behind the leading row.

**The State Has One Color Rule.** Green means "next" on the director's desk and red means "on air". Neither is used for anything else there.

## Typography

Figures, and all text on the big screen, use Archivo Variable (`--figures`), with Noto Sans TC for Chinese on the big screen. Coach and director pages keep the platform stack for text. A long name first gets narrower letters and only then smaller ones (`fitText`).

**The Measurement Type Rule.** Monospace is for time, frame, revision and track identifiers only, not for product personality.

## Big screen

The stage is always 1920x1080 and scaled to its window. There are three layers: the arena out of focus (`StageBackdrop`), one court in three dimensions (`StageCourt`) and the picture (`StageCurtain`).

- From a picture to a board the camera pulls focus, and back again.
- From one picture to another a thin line draws the new picture over the old one. Nothing opens before the first frame is there.
- From board to board only the camera above the court moves.
- The two team plates are never replaced. The score in the corner grows into the headline of a board and shrinks back.
- All of it uses the timing in `app/lib/stageMotion.ts`.

## Score sheet

Rallies are shown as the scorer writes them (`Scoresheet`): one box per rally with the new score of the side that won it, home high and away low. It replaces long rally lists on the coach pages and the director's desk.

## Layout

Coach screens use one top bar with the match title and the four sections, and give the rest to the content. Every page fits the viewport; only lists scroll. The director's desk sizes both monitors from the height of the window, so the take button is always visible.

The Annotation workstation uses a thin window-style toolbar, a video workspace with a fixed but resizable-feeling inspector, a transport row, buffer rail, editable timeline and compact command deck. No nested card grid is used inside the editor.

**The One Working Plane Rule.** Video, transport and timeline share a single aligned horizontal coordinate system wherever time is represented.

## Elevation & Depth

Content surfaces are primarily separated by tone and spacing. Annotation depth is tonal: video black, editor graphite, inspector charcoal and floating popovers one step lighter.

**The Chrome Floats, Content Does Not Rule.** Shadows belong to toolbars, drawers and transient surfaces; ordinary rows stay flat.

## Shapes

Corners are small: 3–6px on controls and panels, 10px on the one leading panel of the home page. Pills are limited to short status badges and segmented controls. Timeline masks stay low-radius so duration remains visually measurable.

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
- **Don't** use decorative glass, colored glows or large empty headers.
