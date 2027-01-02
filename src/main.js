// Austin Bat City: glide over a 3D Austin made from open map data
// Settings in the address, like ?radius=40&t=30
//   radius  how far out simple buildings load, in kilometers, 4 to 40, the whole city
//   t       time of day on the film's clock, from 0, morning, through 26, late afternoon, to 45, night
//   stats   show the frame rate
'use strict';

const settings = new URLSearchParams(location.search);
const setting = (name, value)=> parseFloat(settings.get(name)) || value;
const worldRadius = clamp(setting('radius', 40), 4, 40)*1000;
const intro = document.getElementById('intro'), loadingBar = intro.querySelector('i');
let skyBall, cityReady = false, loadedBytes = 0;

// ring files hold the tiles out to these distances
const ringFiles = [0, 1, 2, 3].filter(i=> [0, 4, 9, 18][i]*1000 < worldRadius);
const loadTotal = 8.7e6 + [0, .59e6, 1.26e6, 2.45e6].slice(0, ringFiles.length).reduce((a, b)=> a + b);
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
    setTimeOfDay(setting('t', 26.3));
    setShaderUniform('uHaze', 1/45000);
    setShaderUniform('uEdge', worldRadius*1.9);
    setShaderUniform('uExposure', .8);

    // everything downloads at once, and is built as the engine waits
    const start = performance.now();
    const load = [loadBin('ground.bin'), loadBin('downtown.bin'), loadBin('landmarks.bin?3'),
        Promise.all(ringFiles.map(i=> loadBin(`buildings${i}.bin`))),
        Promise.all(ringFiles.filter(i=> i < 3).map(i=> loadBin(`trees${i}.bin`))),
        Promise.all(['c', 'b', 'a'].map(k=> loadPhoto(`photo_${k}.webp`)))];
    const [ground, downtown, landmarks, buildings, trees, photos] = await Promise.all(load);
    const downloaded = performance.now();
    photoTextures = photos;
    buildGround(ground);
    buildDowntown(downtown);
    buildLandmarks(landmarks);
    buildCongressStreet(congressBridge);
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
    if (keyWasPressed('KeyP')) pictureWanted = true;
    if (flyer.steer.length() > .2) introSeen();
}

// the title leaves once someone is flying, the help for each way to move shows for a while when it changes
const help = document.getElementById('help'), helpTexts = {
    glide: 'Move the mouse to steer. Hold the left button to go faster, the right one to go slower. Space or Escape to stop and look around.',
    direct: 'Drag to look, W A S D to move, Q and E for down and up, wheel to go forward and back. P saves a picture. Space or Escape to glide.'};
let helpTimer;
function introSeen() { intro.classList.contains('gone') || (intro.classList.add('gone'), showHelp()); }
function showHelp()
{
    intro.classList.add('gone');
    help.textContent = flyer.gliding ? helpTexts.glide : helpTexts.direct;
    help.classList.add('show');
    clearTimeout(helpTimer);
    helpTimer = setTimeout(()=> help.classList.remove('show'), 9000);
}

// a picture of just the city, with the credit the map data asks for in its corner
// taken at the end of the next frame, as what was drawn is gone once it is shown
let pictureWanted = false;
function savePicture()
{
    pictureWanted = false;
    const canvas = document.createElement('canvas'), w = canvas.width = glCanvas.width, h = canvas.height = glCanvas.height;
    const context = canvas.getContext('2d'), size = round(clamp(h/72, 11, 30));
    context.drawImage(glCanvas, 0, 0);
    context.font = size + 'px ' + getComputedStyle(document.body).fontFamily;
    context.textAlign = 'right';
    context.fillStyle = '#fffc';
    context.shadowColor = '#000a';
    context.shadowBlur = size/3;
    context.fillText('Austin Bat City   Map data © OpenStreetMap contributors', w - size, h - size);
    canvas.toBlob(blob=>
    {
        const d = new Date, two = (n)=> String(n).padStart(2, '0');
        saveDataURL(URL.createObjectURL(blob), `austin-bat-city-${d.getFullYear()}-${two(d.getMonth()+1)}-${two(d.getDate())}-${
            two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.png`, 9000);
    });
}

// the time of day slider and the picture button; what happens on them is kept from the engine, which would steer by it
const dayPanel = document.getElementById('day'), daySlider = dayPanel.querySelector('input');
const pictureButton = document.getElementById('picture');
pictureButton.addEventListener('click', ()=> { pictureWanted = true; pictureButton.blur(); });
daySlider.value = setting('t', 26.3);
daySlider.addEventListener('input', ()=> setTimeOfDay(+daySlider.value));
daySlider.addEventListener('change', ()=> daySlider.blur());
for (const name of ['mousedown', 'mouseup', 'touchstart', 'touchmove', 'touchend', 'wheel', 'keydown'])
    for (const panel of [dayPanel, pictureButton]) panel.addEventListener(name, event=> event.stopPropagation());
for (const panel of [dayPanel, pictureButton])
{
    panel.addEventListener('mouseenter', ()=> onPanel = true);
    panel.addEventListener('mouseleave', ()=> onPanel = false);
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
    pictureWanted && cityReady && savePicture();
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
    view(x, y, z, yaw, pitch=0)
    {
        Object.assign(flyer, {pos: vec3(x, y, z), yaw, pitch, roll: 0, speed: 0, frozen: true});
        render3D.camera.fov = 1;
    },
    release() { flyer.frozen = false; },
    get ready() { return cityReady; }
};

setShowSplashScreen(false);
setEngineVariableStep(true); // one update a frame, so motion is smooth on any display
setCanvasPixelRatio(min(devicePixelRatio, 1.5));
setInputWASDEmulateDirection(true);
engineInit(gameInit, gameUpdate, gameUpdatePost, gameRender, gameRenderPost);
