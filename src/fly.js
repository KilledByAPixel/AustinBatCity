// Two ways to move: gliding, always drifting forward and steered by where the mouse is, and direct, where the camera
// stays put until it is moved; a click, the space bar or Escape switches between them. Buildings do not stop you
'use strict';

const flyer = {pos: vec3(-250, 95, 2350), yaw: .12, pitch: 0, roll: 0, speed: 45, steer: vec2(), move: vec3(),
    gliding: true, frozen: false};
let steerWithMouse = false, lastMouse, press; // press is where and when the button went down
let onPanel = false; // the mouse is over the controls on the page
let touching = false;
document.addEventListener('touchstart', ()=> touching = true);

function setGliding(gliding)
{
    flyer.gliding = gliding;
    flyer.steer = vec2();
    flyer.move = vec3();
    steerWithMouse = false; // from the next time it moves
    lastMouse = undefined;
    showHelp();
}

// a click is short, and stays in place when dragging would look around; holding is something else
function updateClicks()
{
    if (keyWasPressed('Space') || keyWasPressed('Escape')) return setGliding(!flyer.gliding);
    if (mouseWasPressed(0)) press = {pos: mousePosScreen.copy(), last: mousePosScreen.copy(), time: performance.now(), far: 0};
    if (press) press.far = max(press.far, mousePosScreen.distance(press.pos));
    if (mouseWasReleased(0) && press)
    {
        const click = (press.far < 6 || flyer.gliding && !touching) && performance.now() - press.time < 300;
        press = undefined;
        click && setGliding(!flyer.gliding);
    }
}

// where the player is steering while gliding, each way from -1 to 1
function steerInput()
{
    const keys = keyDirection();
    if (keys.lengthSquared()) { steerWithMouse = false; return keys; }
    if (touching)
        return press ? mousePosScreen.subtract(press.pos).scale(1/120).multiply(vec2(1, -1)).clampLength(1) : vec2();
    if (lastMouse && mousePosScreen.distance(lastMouse) > 1) steerWithMouse = true;
    lastMouse = mousePosScreen.copy();
    if (!steerWithMouse || !mouseInWindow || onPanel) return vec2();
    const v = mousePosScreen.subtract(mainCanvasSize.scale(.5)).divide(mainCanvasSize.scale(.5)).multiply(vec2(1, -1));
    // still in the middle, gentle near it, full at the edges
    const curve = (x)=> sign(x)*clamp((abs(x) - .04)/.86)**1.4;
    return vec2(curve(v.x), curve(v.y));
}

function updateFlight(dt)
{
    const f = flyer, p = f.pos, exp = Math.exp, ease = (rate)=> 1 - exp(-rate*dt);
    // while gliding the left button goes faster and the right one slower
    const buttons = f.gliding && !touching && !onPanel, slow = buttons && mouseIsDown(2);
    const fast = slow ? .2 : keyIsDown('ShiftLeft') || keyIsDown('ShiftRight') || buttons && mouseIsDown(0) ? 3.2 : 1;
    const height = max(0, p.y - groundHeight(p.x, p.z));
    updateClicks();

    if (f.gliding)
    {
        f.steer = f.steer.lerp(steerInput(), ease(5));
        // turn, and level out by itself when the mouse is back in the middle
        f.yaw -= f.steer.x*1.15*dt;
        f.pitch = lerp(f.pitch, f.steer.y*(f.steer.y < 0 ? 1.15 : .85), ease(2.6));
        f.roll = lerp(f.roll, -f.steer.x*.55, ease(3));
        // faster up high, where the city passes slowly, and a dive gains some speed
        f.speed = lerp(f.speed, clamp(26 + height*.24, 26, 330)*(1 - sin(f.pitch)*.35)*fast, ease(slow ? 3 : 1.6));
        const c = cos(f.pitch)*f.speed*dt;
        p.x -= sin(f.yaw)*c;
        p.z -= cos(f.yaw)*c;
        p.y += sin(f.pitch)*f.speed*dt;
    }
    else
    {
        // the view turns the way the mouse is dragged, but a finger holds on to what is under it
        if (press)
        {
            const drag = mousePosScreen.subtract(press.last), scale = render3D.camera.fov/mainCanvasSize.y*(touching ? 1 : -1.6);
            press.last = mousePosScreen.copy();
            f.yaw += drag.x*scale;
            f.pitch = clamp(f.pitch + drag.y*scale, -1.55, 1.55);
        }
        f.roll = lerp(f.roll, 0, ease(5));
        // move the way the camera looks, starting and stopping softly
        const keys = keyDirection(), rise = keyIsDown('KeyE') - keyIsDown('KeyQ');
        const s = sin(f.yaw), c = cos(f.yaw), up = sin(f.pitch), level = cos(f.pitch);
        const want = vec3(keys.x*c - keys.y*s*level, keys.y*up + rise, -keys.x*s - keys.y*c*level);
        f.move = f.move.lerp(want.scale(clamp(18 + height*.5, 18, 700)*fast), ease(7));
        // the wheel goes forward and back
        if (mouseWheel) f.move = f.move.add(vec3(-s*level, up, -c*level).scale(-sign(mouseWheel)*clamp(30 + height*.6, 30, 900)));
        f.pos = p.add(f.move.scale(dt));
        f.speed = f.move.length();
    }

    // the only thing in the way is the ground, met softly
    const low = groundHeight(f.pos.x, f.pos.z) + 2.5;
    if (f.pos.y < low) f.pos.y = max(lerp(f.pos.y, low, ease(12)), low - 1.5);
    f.pos.y = min(f.pos.y, 9000);
    const edge = worldRadius*.9, out = hypot(f.pos.x, f.pos.z); // no further than what is loaded
    if (out > edge) f.pos.x *= edge/out, f.pos.z *= edge/out;
}

// how far it is to the nearest thing, roughly and never too much
function openSpace(p)
{
    let open = .9;
    const top = (x, z)=> max(roofHeight(x, z), groundHeight(x, z) + 9); // trees and small buildings are 9 at most
    if (roofHeight(p.x, p.z) > p.y) return open;
    for (const r of [3, 6, 12, 24, 48, 96, 192])
    {
        for (let i = 0; i < 12; ++i)
            if (top(p.x + cos(i*PI/6)*r, p.z + sin(i*PI/6)*r) > p.y - r) return open;
        open = r*.5;
    }
    return open;
}

let nearScale = 1; // for the flicker test
function updateCamera()
{
    const f = flyer, camera = render3D.camera;
    camera.pos = f.pos.copy();
    camera.rotation = vec3(f.pitch, f.yaw, f.roll);
    camera.fov = lerp(camera.fov, 1.0 + (f.gliding ? clamp(f.speed/900)*.35 : 0), .06);
    // the depth buffer tells far things apart the better the further out it starts
    camera.near = openSpace(f.pos)*nearScale;
    camera.far = worldRadius*2.2;
}
