# Austin Grackle

Fly over a 3D Austin, Texas, in the browser, like one of the grackles that own the place. Made from open map data with [LittleJS](https://github.com/KilledByAPixel/LittleJS).

There are two ways to move, and the space bar or Escape switches between them, or a tap on a touch screen:

- **Gliding**: you drift forward and the mouse steers. Hold the left button to go faster and the right one to go slower.
  You also go faster the higher you are.
- **Direct**: the camera stays put. Drag to look around, W A S D or the arrow keys to move, Q and E for down and up,
  and the wheel to go forward and back.

Shift makes both faster. Nothing but the ground stops you. The slider at the bottom right sets the time of day, and
P or the button next to it saves a picture.

## Run it

There is nothing to build. The page needs a web server, any will do. With Node:

    node tools/serve.mjs

then open http://localhost:8126

Settings go in the address, like `?radius=9&t=33`:

- `radius` is how far out buildings load, in kilometers, from 4 to 40. The default is 40, the whole city.
- `t` is the time of day it starts at: 0 morning, 26 late afternoon, 33 dusk, 42 night.
- `stats` shows the frame rate.

## How it works

- `src/data.js` loads the packed map files
- `src/city.js` turns them into buildings, trees, ground and water
- `src/shaders.js` draws the windows, streets, light, haze and sky
- `src/shadow.js` draws the shadow maps, only when the sun moves or you have gone some way, as the city stands still
- `src/fly.js` is the two ways to move
- `src/main.js` starts it all
- `tools/export.py` made the files in `data/` from the source map data, which is not in this repository
- `tools/check.mjs` opens the page in Chrome, takes screenshots and measures the frame rate

## Credits and licenses

Code: MIT, see [LICENSE](LICENSE). Parts of the city's look come from MANIFEST by Kaiven, also MIT, see
[lib/LICENSE-MANIFEST](lib/LICENSE-MANIFEST). LittleJS is MIT, see [lib/LICENSE-LittleJS](lib/LICENSE-LittleJS).

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the Open Database License, with
building footprints from the City of Austin, aerial photos from USDA and USGS, and terrain from NASA. The files in `data/`
have their own terms, see [data/LICENSE.md](data/LICENSE.md).
