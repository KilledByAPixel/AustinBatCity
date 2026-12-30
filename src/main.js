// Austin Fly: glide over a 3D Austin made from open map data
// Settings in the address, like ?radius=40&t=30
//   radius  how far out simple buildings load, in kilometers, 9 to 40
//   t       time of day on the film's clock, from 0, morning, through 26, late afternoon, to 45, night
//   stats   show the frame rate
'use strict';

const settings = new URLSearchParams(location.search);
const setting = (name, value)=> parseFloat(settings.get(name)) || value;
const worldRadius = clamp(setting('radius', 9), 4, 40)*1000;
const intro = document.getElementById('intro'), loadingBar = intro.querySelector('i');
let skyBall, cityReady = false, loadedBytes = 0;

// ring files hold the tiles out to these distances
const ringFiles = [0, 1, 2, 3].filter(i=> [0, 4, 9, 18][i]*1000 < worldRadius);
const loadTotal = 7.5e6 + [0, .59e6, 1.26e6, 2.45e6].slice(0, ringFiles.length).reduce((a, b)=> a + b);
function loadProgress(bytes)
{
    loadedBytes += bytes;
    loadingBar.style.width = min(100, loadedBytes/loadTotal*100) + '%';
}

async function gameInit()
{
    new Render3DPlugin;
    render3D.anisotropy = 8;
    render3D.shadows = true;
    render3D.shadowMapSize = 4096;
    render3D.shadowRange = 1600;
    render3D.shadowBias = .0011;
    setTimeOfDay(setting('t', 26.3));
    setShaderUniform('uHaze', 1/45000);
    setShaderUniform('uEdge', worldRadius*1.9);
    setShaderUniform('uExposure', .8);
    setShaderUniform('uShadowRange', render3D.shadowRange);

    // everything downloads at once, and is built as the engine waits
    const start = performance.now();
    const load = [loadBin('ground.bin'), loadBin('downtown.bin'), loadBin('landmarks.bin'),
        Promise.all(ringFiles.map(i=> loadBin(`buildings${i}.bin`))),
        Promise.all(ringFiles.filter(i=> i < 3).map(i=> loadBin(`trees${i}.bin`))),
        Promise.all(['c', 'b', 'a'].map(k=> loadPhoto(`photo_${k}.webp`)))];
    const [ground, downtown, landmarks, buildings, trees, photos] = await Promise.all(load);
    const downloaded = performance.now();
    photoTextures = photos;
    buildGround(ground);
    buildDowntown(downtown);
    buildLandmarks(landmarks);
    buildRamps(congressBridge);
    buildings.forEach(data=> buildBuildings(data));
    trees.forEach(data=> buildTrees(data, 5000));
    skyBall = buildSkyBall();
    austin.loadTimes = {download: downloaded - start, build: performance.now() - downloaded, bytes: loadedBytes};
    intro.classList.add('ready');
    cityReady = true;
}

function setTimeOfDay(t)
{
    const day = dayAt(t);
    for (const name in day)
        setShaderUniform(name, day[name]);
    render3D.sunDirection = day.uSunDir;
}

function gameUpdate()
{
    if (!cityReady) return;
    flyer.frozen || updateFlight(timeDelta);
    if (flyer.steer.length() > .2) intro.classList.add('gone');
}

function gameUpdatePost()
{
    if (!cityReady) return;
    updateCamera();
    skyBall.pos3D = render3D.camera.pos.copy();
    skyBall.scale3D = vec3(render3D.camera.far*.9);
}

function gameRender() {}

function gameRenderPost()
{
    if (settings.has('stats'))
        drawTextScreen(`${frameRateShown()} fps`, vec2(60, 24), 22, WHITE, 4, BLACK);
}
let frameTimes = [];
function frameRateShown()
{
    frameTimes.push(performance.now());
    if (frameTimes.length > 60) frameTimes.shift();
    return round(1000*(frameTimes.length - 1)/(frameTimes.at(-1) - frameTimes[0]) || 0);
}

// for tests and screenshots: austin.view(x, height, z, yaw, pitch) puts the camera there and holds it
const austin = window.austin =
{
    flyer, setTimeOfDay, cityObjects,
    view(x, y, z, yaw, pitch=0) { Object.assign(flyer, {pos: vec3(x, y, z), yaw, pitch, roll: 0, frozen: true}); },
    release() { flyer.frozen = false; },
    get ready() { return cityReady; }
};

setShowSplashScreen(false);
setEngineVariableStep(true); // one update a frame, so motion is smooth on any display
setCanvasPixelRatio(min(devicePixelRatio, 1.5));
setInputWASDEmulateDirection(true);
engineInit(gameInit, gameUpdate, gameUpdatePost, gameRender, gameRenderPost);
