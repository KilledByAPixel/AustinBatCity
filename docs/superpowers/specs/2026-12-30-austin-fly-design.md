# Austin Bat City: design

Called Austin Fly until 2026-12-30, then Austin Grackle until 2026-12-31.

2026-12-30. Name, flying style, desktop first and the later extras were chosen by Frank. Everything marked *(my call)* was decided by Claude and is open to change.

## What and why

A web page where anyone can glide over a 3D Austin. It should feel good to fly and show off LittleJS. It uses the data behind the film in `austin_film`, and is meant to become an open source repo on GitHub Pages.

A failure even if it works: a slow page, a long wait before flying, or controls that need explaining.

## Flying

You are always drifting forward, like a bird.

- **Steer:** mouse position turns and climbs or dives, and the view banks into the turn. Arrow keys or WASD do the same.
- **Speed up:** hold the left button or Space. **Brake to a hover:** hold the right button or Shift, and still look around.
- Speed grows with height, so streets feel fast and crossing the city is not slow *(my call)*.
- Ground, water and buildings are solid and nudge you away. You can fly under the Congress bridge *(my call)*.
- Touch steering (drag to steer) uses the same code but is not tuned until later.

## Look

The film's look, simplified: aerial photos on real terrain, window grids drawn by a shader, sun shadows near you, haze in the distance. One time of day for the first test: warm late afternoon *(my call)*. No sound in the first test.

## First test

Downtown in detail (the film's 328,000 vertex mesh), the river, Capitol, Frost, Independent, UT Tower, stadium, Congress bridge, nearby trees, and simple buildings around them so the horizon is not empty.

A `?radius=` setting in the address loads simple buildings further out, up to all 620,314, so the decision about the whole city rests on a measurement.

Measured in a real Chrome window on the GPU at 1920x1080:

| | Goal |
|---|---|
| Frame rate downtown | steady 60 |
| Download before flying | under 15 MB |
| Whole city loaded | steady 60, or a clear idea of what must be simplified |

## How it is built

- **Page:** plain LittleJS (a copy of its release build in the repo) and its own 3D renderer. No other libraries, no build step.
- **Export:** one Python script reads `austin_film` (never writes there) and makes compact binary files in `data/`, which are committed. Visitors and contributors do not need the film project.
- **Simple buildings:** position, size, angle, height, ground height and type per building, grouped in tiles about 2 km across. The page builds the shapes on load.
- **Downtown and landmarks:** exported as ready-made geometry with positions rounded to about 10 cm.
- **Ground:** height grid plus shrunken aerial photos, sharp downtown and coarser further out.
- Units are metres: x east, y up, z south.

## Approaches considered

1. **Numbers in, shapes built on load (chosen).** Smallest download: 620,315 buildings tested at 3.0 MB compressed, without ground height or type. Costs a moment of building on load.
2. **Ready-made meshes for everything.** Simplest page, but the film's far city is 266 MB, so it would need heavy cutting and streaming.
3. **three.js, from the `austin3d` prototype.** Known to work downtown, but does not show off LittleJS.

## Later, only if the test passes

The whole city and the time of day are in. Next, jump to landmarks, then phones. Not planned: bats, traffic, city assembling intro, game rules, accounts, a server.

## Changed after Frank flew it (2026-12-30)

- The whole city is the default, and running smoothly comes before detail.
- Buildings no longer stop or push the camera. There is a direct camera mode next to gliding.
- Shadows cover 18 km and are drawn once, not every frame.
- Every bridge ends on its street, and nothing may hang in the air: `node tools/check.mjs --floating` looks for it.
- Streets are drawn for the 16 km around downtown, not only the 4 km in the middle.
- No bats and no traffic, to keep it simple.

## Licences, before anything is published

- Code: MIT. LittleJS: MIT, notice kept. Anything from the film's `kit/` or `tools/`: MANIFEST by Kaiven, MIT, notice kept.
- `data/`: derived from OpenStreetMap, so the building, road and water files are shared under ODbL with their own licence file.
- Visible on the page: "© OpenStreetMap contributors" with a link, City of Austin, USGS/USDA NAIP, SRTM.
- No GitHub repo, push or publishing until Frank says so.

## What the test measured (2026-12-30)

Visible Chrome window, 1920x1080, RTX 2070 SUPER, i7-3770, a 24 second flight through downtown and up over the city.
Other programs kept the processor at 30 to 97% throughout, so these are low estimates; a run on an idle PC is still to do.

| | 9 km around downtown | whole city |
|---|---|---|
| Download, all in | 10.1 MB | 14.0 MB |
| Frame rate, screen limit off | 151 | 112 |
| Frame rate at 60 Hz, final version, PC busy | 58.1 and 58.9 | 59.4 and 57.5 |
| Slowest 1% of frames in those runs | 47 and 25 ms | 28 and 35 ms |

An earlier version ran downtown at 59.9 with the slowest 1% at 20 ms, when the PC was less busy.
The limit was never the graphics card but about 2,750 map tiles handled one by one by the engine; they are now drawn as two
objects, which took the whole city from 72 to 112.
