# Austin Fly

Glide over a 3D Austin, Texas, in the browser. Made from open map data with [LittleJS](https://github.com/KilledByAPixel/LittleJS).

Move the mouse to steer. Hold the left button or space to speed up, the right button or shift to hover.
The arrow keys and WASD steer too. You fly faster the higher you are.

## Run it

There is nothing to build. The page needs a web server, any will do. With Node:

    node tools/serve.mjs

then open http://localhost:8126

Settings go in the address, like `?radius=40&t=33`:

- `radius` is how far out buildings load, in kilometers, from 4 to 40. 9 is the default, 40 is the whole city.
- `t` is the time of day: 0 morning, 26 late afternoon, 33 dusk, 42 night.
- `stats` shows the frame rate.

## How it works

- `src/data.js` loads the packed map files
- `src/city.js` turns them into buildings, trees, ground and water
- `src/shaders.js` draws the windows, streets, light, haze and sky
- `src/fly.js` is the gliding and what you bump into
- `src/main.js` starts it all
- `tools/export.py` made the files in `data/` from the source map data, which is not in this repository
- `tools/check.mjs` opens the page in Chrome, takes screenshots and measures the frame rate

## Credits and licenses

Code: MIT, see [LICENSE](LICENSE). Parts of the city's look come from MANIFEST by Kaiven, also MIT, see
[lib/LICENSE-MANIFEST](lib/LICENSE-MANIFEST). LittleJS is MIT, see [lib/LICENSE-LittleJS](lib/LICENSE-LittleJS).

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the Open Database License, with
building footprints from the City of Austin, aerial photos from USDA and USGS, and terrain from NASA. The files in `data/`
have their own terms, see [data/LICENSE.md](data/LICENSE.md).
