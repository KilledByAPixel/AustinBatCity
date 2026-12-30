// Gliding: always drifting forward, steered by where the mouse is, banked into the turn
'use strict';

const flyer = {pos: vec3(-250, 95, 2350), yaw: .12, pitch: 0, roll: 0, speed: 45, steer: vec2(), frozen: false,
    turn: 0, turnLeft: 0}; // which way it is turning off a wall, and how many more metres it keeps to that way
let steerWithMouse = false, lastMouse, touchStart;

// where the player is steering, each way from -1 to 1
function steerInput()
{
    const keys = keyDirection();
    if (keys.lengthSquared()) { steerWithMouse = false; return keys; }
    if (isUsingTouch())
    {
        // drag from where the finger went down
        if (!mouseIsDown(0)) return touchStart = undefined, vec2();
        touchStart ||= mousePosScreen.copy();
        return mousePosScreen.subtract(touchStart).scale(1/120).multiply(vec2(1, -1)).clampLength(1);
    }
    if (lastMouse && mousePosScreen.distance(lastMouse) > 1) steerWithMouse = true;
    lastMouse = mousePosScreen.copy();
    if (!steerWithMouse || !mouseInWindow) return vec2();
    const v = mousePosScreen.subtract(mainCanvasSize.scale(.5)).divide(mainCanvasSize.scale(.5)).multiply(vec2(1, -1));
    // still in the middle, gentle near it, full at the edges
    const curve = (x)=> sign(x)*clamp((abs(x) - .04)/.86)**1.4;
    return vec2(curve(v.x), curve(v.y));
}
const isUsingTouch = ()=> isTouchDevice && inputTouchUsed;
let inputTouchUsed = false;
document.addEventListener('touchstart', ()=> inputTouchUsed = true);

function updateFlight(dt)
{
    const f = flyer, ease = (rate)=> 1 - exp(-rate*dt), exp = Math.exp;
    const boost = keyIsDown('Space') || mouseIsDown(0) && !isUsingTouch();
    const brake = keyIsDown('ShiftLeft') || mouseIsDown(2);
    f.steer = f.steer.lerp(steerInput(), ease(5));

    // turn, and level out by itself when the mouse is back in the middle
    f.yaw -= f.steer.x*1.15*dt;
    f.pitch = lerp(f.pitch, f.steer.y*(f.steer.y < 0 ? 1.15 : .85), ease(2.6));
    f.roll = lerp(f.roll, -f.steer.x*(brake ? .12 : .55), ease(3));

    // faster up high, where the city passes slowly, and a dive gains some speed
    const height = max(0, f.pos.y - groundHeight(f.pos.x, f.pos.z));
    let speed = clamp(26 + height*.24, 26, 330)*(1 - sin(f.pitch)*.35);
    if (boost) speed *= 3.2;
    if (brake) speed = 0;
    f.speed = lerp(f.speed, speed, ease(brake ? 3 : 1.6));

    const c = cos(f.pitch), move = f.speed*dt;
    const steps = ceil(move/3) || 1; // small steps, so nothing thin is flown through
    for (let i = 0; i < steps; ++i)
    {
        f.pos.x -= sin(f.yaw)*c*move/steps;
        f.pos.z -= cos(f.yaw)*c*move/steps;
        f.pos.y += sin(f.pitch)*move/steps;
        keepOut(f, move/steps);
    }
    f.pos.y = min(f.pos.y, 9000);
    const edge = worldRadius*.9; // turn back at the edge of what is loaded
    const out = hypot(f.pos.x, f.pos.z);
    if (out > edge) f.pos.x *= edge/out, f.pos.z *= edge/out;
}

// slide along buildings, over roofs and above the ground
function keepOut(f, step)
{
    const p = f.pos, room = 7;
    let px = 0, pz = 0;
    for (let i = 0; i < 12; ++i)
    {
        const a = i/12*2*PI, x = cos(a), z = sin(a);
        if (roofHeight(p.x + x*room, p.z + z*room) > p.y - 2.5) px -= x, pz -= z;
    }
    const push = hypot(px, pz);
    if (push > .1)
    {
        // take back only the part of the step that goes into the wall, so the rest slides along it
        px /= push, pz /= push;
        const into = -(sin(f.yaw)*px + cos(f.yaw)*pz), side = sin(f.yaw)*pz - cos(f.yaw)*px;
        const back = max(0, -into)*step + .06 + step*.15;
        p.x += px*back, p.z += pz*back;
        // and turn the nose along the wall, quicker the more head on it is,
        // keeping to one way round so that it also gets out of corners
        if (f.turnLeft <= 0) f.turn = side < 0 ? -1 : 1;
        f.turnLeft = 25;
        if (into < .05) f.yaw += f.turn*(.25 - into)*step*.07;
    }
    else f.turnLeft -= step;
    const roof = roofHeight(p.x, p.z);
    if (roof > p.y - 3) p.y += min(roof + 3 - p.y, step + .3);
    p.y = max(p.y, groundHeight(p.x, p.z) + 2.5);

    // the Congress bridge: over the deck or under it, between the piers
    const b = congressBridge;
    if (!b) return;
    const dx = p.x - b.x, dy = -p.z - b.y, u = dx*cos(b.rot) + dy*sin(b.rot), v = dy*cos(b.rot) - dx*sin(b.rot);
    if (abs(u) > 13 || abs(v) > 147) return;
    if (p.y > 6 && p.y < 14) p.y = p.y < 9.5 ? 6 : 14;
    const span = 290/7, pier = (v + 145)/span, off = (pier - round(pier))*span;
    if (p.y <= 6 && abs(off) < 4)
    {
        const go = (off < 0 ? -4 : 4) - off;
        p.x -= sin(b.rot)*go, p.z -= cos(b.rot)*go;
    }
}

function updateCamera()
{
    const f = flyer, camera = render3D.camera;
    camera.pos = f.pos.copy();
    camera.rotation = vec3(f.pitch, f.yaw, f.roll);
    camera.fov = lerp(camera.fov, 1.0 + clamp(f.speed/900)*.35, .06);
    // the depth buffer reaches further the further the near plane can be
    const height = f.pos.y - groundHeight(f.pos.x, f.pos.z);
    camera.near = clamp(height*.06, .8, 12);
    camera.far = worldRadius*2.2;
}
