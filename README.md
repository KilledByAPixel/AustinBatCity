# Austin Bat City

**[Play it in your browser](https://killedbyapixel.github.io/AustinBatCity/)**

[![Downtown Austin at dusk, seen from over the river](docs/preview.jpg)](https://killedbyapixel.github.io/AustinBatCity/)

Fly over all of Austin, Texas, like one of the bats that live under the Congress Avenue bridge. Swoop between the towers
downtown, slip under the bridge, circle the Capitol, or head for the hills and watch the lights come on at dusk.

It's free, there is nothing to install, and there is no score and no way to crash. It works best on a computer with a mouse.

## How to play

You are always gliding forward. Move the mouse to steer.

| While gliding | |
|---|---|
| Mouse | Steer |
| Hold the left button | Go faster |
| Hold the right button | Go slower |
| Space or Escape | Stop and look around |

| While stopped | |
|---|---|
| Drag the mouse | Look around |
| W A S D or arrow keys | Move |
| Q and E | Down and up |
| Mouse wheel | Forward and back |
| Space or Escape | Glide again |

**Any time:** hold Shift to go faster, press P to save a picture, and use the slider at the bottom right to go from morning
to night.

You go faster the higher you are, so climb to cross the city and come down low to explore it.

## How it was made

The city is real. Its 620,000 buildings, its streets, bridges and creeks, and the shape of the land all come from open map
data, and the ground is colored by aerial photos. The Capitol, the UT Tower, the Congress Avenue bridge and a few other
landmarks were each modeled on their own.

The whole city is a download of about 15 MB. There are no pictures of the buildings in it: every window, wall and light is
drawn by code from the building's shape. It runs on [LittleJS](https://github.com/KilledByAPixel/LittleJS), a small open
source game engine.

It's a picture of the city, not a map. Building shapes are simplified, and the details of most of them are made up.

## Credits

- Made by [Frank Force](https://github.com/KilledByAPixel) with [LittleJS](https://github.com/KilledByAPixel/LittleJS)
- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
- Building footprints from the City of Austin
- Aerial photos from USDA and USGS
- Terrain from NASA
- Parts of the city's look come from MANIFEST by Kaiven

The code is under the [MIT license](LICENSE). The map data has its [own terms](data/LICENSE.md), and the licenses of
[LittleJS](lib/LICENSE-LittleJS) and [MANIFEST](lib/LICENSE-MANIFEST) are included.
