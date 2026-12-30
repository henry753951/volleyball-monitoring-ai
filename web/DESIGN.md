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

The tokens live in `app/assets/css/tokens.css`, and nowhere else. Everything is graphite, white and gray; the match picture brings the colour. Only four things may be coloured: the home kit (`--home`), the away kit (`--away`), the ball (`--ball`) and what is on air (`--onair`). Both kit colours are kept on the server for every device (`useMatchKits`): what a person chose on the setup page or at the desk, else what was read from the shirts, else the usual two.

**The Thin Colour Rule.** A kit colour is an edge, an underline, a bar or a route. It never fills a panel and is never text on paper (too little contrast).

**The Role Rule.** Components use role names, not the base colours: `--bg --surface --surface-2 --hover --text --text-2 --line --fill --on-fill --focus --good --bad --warn`. The same component then works on both grounds. Pages are light. The top bar, pictures, the court and everything that floats above a picture (popover, tooltip, select, dialog) carry the class `surface-dark`. The side sheet is `surface-light`. Portalled content sits under `<body>`, so the floating primitives set the class themselves.

**The One Hit Palette Rule.** A kind of hit has one colour on the court, the timeline, the lists and the overlay: `--hit-serve --hit-receive --hit-set --hit-attack --hit-block --hit-other`. An attack is red and a block purple because the user wants to read them at once. Use `hitVar(key)` in styles and `hitColor(key)` on a canvas (`app/utils/replay/hitColors.ts`).

**The Flight Colour Rule.** The way of the ball is a thin quiet line; its colour is a light that flies with the ball and runs out behind it (`utils/replay/ballLight.ts`), on film, courts and highlights alike. It is the colour that the hit has on the timeline; a serve, an attack and a block shine brighter than the rest. At a hit the old light runs out and a new one begins: never cut, never blend two colours along a line, never stripe or taper it.

**The State Has One Color Rule.** Green means "next" on the director's desk and red means "on air". Neither is used for anything else there.

## Typography

Figures, and all text on the big screen, use Archivo Variable (`--figures`), with Noto Sans TC for Chinese on the big screen. Coach and director pages keep the platform stack for text. A long name first gets narrower letters and only then smaller ones (`fitText`).

Sizes are `--text-xs` to `--text-score` (12 13 14 16 18 22 28 40 56 px) and weights 400, 600 and 700. Nothing on a coach page is smaller than 12px.

**The Measurement Type Rule.** Monospace is for time, frame, revision and track identifiers only, not for product personality.

## Big screen

The stage is always 1920x1080 and scaled to its window. Its language is solid: blocks in the colour of a team with the text on them, ink for the rest. No dark box with a coloured edge, no blurred wall. Colours come from the shirts (`useShirtColors`) until the director chooses others, and `--home-ink` / `--away-ink` are what can be read on them.

- The match comes first. Nothing large stands on it while the ball is played: a call looks for a free place (`quietPlace`), away from every player and from the way the ball is about to take.
- Only who plays the ball is marked, from just before the hit until it has left their hands. Everybody at once is a switch of the director.
- Which team stands on which side is written at both sides of the picture, always.
- A picture comes and goes behind the doors (`StageStinger`): the colours of both teams close, each with its own name and score, the next picture is put in place, and they open when it can play. A slow line makes that moment longer, never jerky or black.
- A point is told before anything else comes: the number of the team that scored travels to its own line in the corner and turns over there. The other number does not move.
- While a video jumps, its last picture is held (`StageHeld`).
- A replay never stops on its last picture. When its point has been told, the doors close and open on the live picture, or without one on the score of the sets, on the next rally, or on the same again (`app/utils/stageAfter.ts`).
- The model of the court marks where the ball came down only when that is known: seen on the floor, or seen to bounce. A serve or attack lost just above the floor is followed down with a dashed ring and 「推估落點」; after anything less certain there is no mark. It never decides a point.
- Between two scenes of the same player (introduction, highlights, landing zones, ball routes) there are no doors: number, name and colour stay (`StageWho`) and move to their next place, and only what is below them changes. One move ends before the next begins.
- A highlight is one script everywhere (`utils/highlightScript.ts`): the set at normal speed, slow from take-off, the 3D twin from just before the contact through spike and block, the film until the ball is dead, then who got the point. Only the contact that decides is held. Without a twin the footage keeps the same steps. An error has no highlight: the passage plays once and the result belongs to the team that got the point.
- The 3D hall (`lib/twin`) is made from numbers and needs no file. `quality.ts` decides what it may cost: the mirror goes first, then the shadows, the sharpness goes last. Players, ball and lines are always whole. The floor is matt and ends in the dark, colours are those of a camera (`tone.ts`). Dark stands without people (flat ones looked like paper), screens in the team colours, beams of light; the two team names stand on the wall behind their halves as tall letters with the sets and a run of points (`signs.ts`, `hallSigns.ts`). Only those in front of the camera are lit, and all of it is dimmer than the players.
- A board is a picture, not a table: one point, one ball or one attack is one piece (`StageUnits`), and a way is drawn as a way. The colour of a team is a surface with its letters in it (`StagePlane`); no gradients on it, no number cut by an edge.
- A set is a race: two lines that climb, the space between them is the lead, and a run is written on the slope where it happened (`StageFlow`). Kinds of points are shades of the kit with their name under them, never a second set of colours.
- A board has one thing to say: one setter large and every other one in a line below with a strip of cells, one for each ball and numbered by whoever got it (`StageSetterNet`: the net as the team sees it, everybody who is set over the tape in the order in which they stand), one lane for each way of the ball (`StageLanes`). Ways that fan out from one point look like a horse's tail; the ball flies there once and leaves no line. Everything at once as crossing streams was rich but a mess. Other setters and single sets are chosen at the desk (`ScoutPick`).
- The ball on the scoreboard lies with the team that serves (`servingTeam`: the end from which this rally was served). It flies over when a point is told, spins at the serve and lies still otherwise; without a seen serve there is none.
- The camera of a highlight is planned as a whole before it begins (`cameraPlan.ts`): it goes with the ball, which is taken from the film and, where a hard one was lost there, from its way through the hall; it only comes as close as the ball allows, and between two pictures of slow motion the film glides on with the camera that took it. The hall is drawn once behind the scenes first, or the change into 3D stands still.
- A reel plays every point once, so it has one choice of picture (`reelMotion`) and not a first and a second pass.
- The virtual hall answers the play with light, not with words: a hard ball sends a flash along the screens, the floor lights up at every touch, and the name of whoever wins the point shines while the other side goes dark. The letters behind the court are only the two names and their points: the camera moves, so anything else is cut off sooner or later, and a figure that does not fit is not shown. A speed belongs on the picture.
- Everything that moves in a highlight reads one clock (`showClock`), and the film only pulls at it gently (`evenClock`): the film stops a little after the contact and starts again late, and each of that was a leap of the camera.
- A drawn court is rolled out from the net (`openCourt`) before the first ball flies; it never just stands there.
- Words on a board are those of a caption: a title, a unit, a count. No sentence explains how to read the picture; a picture that needs one is drawn anew.
- What stands on a board can be asked for (`StageJump`): a press on a rally, a player or a set puts it on air, at the desk and on the big screen itself. It looks like the text it is.
- A press on a player of the setter board never goes straight into a rally. It opens every ball they set or attacked (`StagePlayerBalls`): one tile for each, under how the serve was received, so it is seen who gets the ball in which situation. The film on the left changes in place, so one can go from ball to ball.
- A bar is as long as its figure. A board styles its teams by class, so a shared surface (`StagePlane`) takes its side as data.
- The live picture has no score: that belongs to a rally that is over. `StageLiveStatus` says what happens on the court and what the system does.
- The live picture is live and nothing else: no score and no replays, only what happens on the court and how far the picture is behind.
- The automatic programme (`utils/director/programme.ts`) is a picture of its own and always a rally behind. A rally comes on when it is known how it ended, is told again in every way that was chosen (turned into 3D, slow, all virtual), and then the score waits (`StageWaiting`): how old it is and what comes next. Whatever the desk puts on air comes in between.
- A score typed in at the desk (`utils/stage/shownScore.ts`) is a difference to the counted one. It changes what the big screen says and nothing that is stored.
- Boards stand on the footage of the match (`StageFootage`), which waits on a frame behind the live picture. From board to board only the figures change.
- Landing zones show both halves, the balls that fly over the net, and only then the figure: whose balls they are has to be clear without a word.
- The big screen decides when a replay starts and ends. The desk only asks and follows.
- On a busy computer it leaves out parts step by step (`app/utils/stageLevel.ts`). Names and score always stay.
- Boards and pictures share the timing in `app/lib/stageMotion.ts`.

## Director's desk

Read from left to right: find it in one list, look at it (green, next), put it on air (red), control it. One press prepares, a second press on the same thing puts it on air. What acts on the picture on air stands under that picture: from the start, stop, the line of the clip, speed, what comes after. When a replay or the match has ended, that place says so (「精華播完了」) with the buttons for the next step. Without a big screen the right monitor is a rehearsal that behaves the same; when the window of the big screen is covered, the desk plays the scene by itself.

## A match for the coach

- One page for the match (`live.vue`): the picture, how the set went, and every rally. A pick plays where the picture is; nobody is sent to another page to watch a rally. The live picture can be pulled back on its own line, and 回直播 returns to it.
- A rally is always one line (`WatchRallyList`): the score, how the point was made and by whom, and below it what the point is based on (`pointReasons`). Never 「推測」 or 「AI 判斷」 without the reason. The desk uses the same line.
- `WatchSetFlow` shows a set at a glance: up and down are the teams, a run of points carries its number.
- `WatchScoreboard` is the only score of a coach page. A column opens its set.
- Rates are shown only from three decided hits on.

## The control page

`/control` is the one list from which all matches are run (`runRows`): live first, then what is worked on, then what needs a hand. One word says what happens now, and four plain links lead on. Making and changing a match exists once, on `/matches/new` and `/matches/[id]/setup`. What the computers do stands behind the second tab, in plain words and without ids; a red dot on that tab means that somebody has to look.

## The court in 3D

`drawBallCourt` is the only drawing of a ball in the air. The coach turns it by hand (`turnOrbit`, `zoomOrbit`), from 後方, 側面 or 俯視. On the big screen `followCamera` leans towards the ball and closes in where it lands; it depends only on the time of the picture. Without a measured ball the big screen shows no court. `FlightsCourt` draws every serve and attack of a match at once.

## What an audience may read

Only figures from the score or from the hit that ended a rally (`audienceRows`). Rates stay with the coach. Speeds are shown with the word that they are estimated from the 3D way of the ball. The ranking of scorers cannot be chosen until four of five winning hits have a name.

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

The marking page is the picture, the route of the points beside it, the timeline and one strip of answers below. No nested card grid is used inside the editor.

- **A thing is changed where it is.** A hit is changed in a small window beside its dot (`AnnotateHitWindow`): kind, player, time, delete. The timeline only jumps to the moment that was clicked; a new hit is added with the button above it, at the picture on screen, with the kind that most often comes next. A click on somebody in the still picture asks who that is. There is no second way to any of it, no mode to enter and nothing to apply: every choice is saved at once and can be taken back.
- The window never asks back. What a person said wins, the rest is worked out (shirt numbers, order of serve).
- `AnnotatePointList` is a score sheet: one column for each team, and the number that went up stands on the colour of its team. Beside it only how the point was made and by whom.
- The window of a hit is `UiPopover` with a `reference`: it follows its dot, glides to the next one, and closes when the dot leaves the view, the picture plays on, or something else is pressed. What floats never gets its own positioning or its own way of closing.
- The rally that is open stays open in the gap beside it, so its end can be moved there; it changes when the picture reaches another rally.
- The court is placed over the picture with `AnnotateCourtStage` and checked with `AnnotateCourtPanel`. Whoever places a point always reads its name beside the pointer and sees it on the plan; which corner is which, and which way the court lies, follows from the picture, so it cannot be placed wrongly. The lines are thin enough that the painted ones show beside them.
- **Say it plainly.** No text that explains itself, calms down or says what will not happen. A label is a word or two, a reason is one fact (「下一球由 IRI 發球」), and where the thing itself shows it there is no text.
- What the system is not sure of is a `Doubt` (`utils/rallyReview.ts`), the same everywhere: amber, one sentence, and the answer that holds now as the first button. An answer is given by hand for good, and the next doubt comes by itself. Whatever does not count (a pause) is no doubt.
- The picture is drawn like the big screen: the way of the ball and whoever plays it. Everything else is a switch.

**The One Working Plane Rule.** Video, transport and timeline share a single aligned horizontal coordinate system wherever time is represented.

The annotation desk is made for a mouse and keeps smaller controls and its own greys. `app.vue` sets `ui-tool` on `<html>` there, and `tokens.css` holds those values.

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
