// Opens the page in Chrome, visits set viewpoints, and saves screenshots and frame times to shots/
//   node tools/check.mjs [--soak] [--floating] [--fly] [--hands] [--flicker] [--window] [--uncapped] [--query "radius=40&t=30"] [--views bridge,capitol] [--name run] [--size 2560x1440] [--time]
// --soak steers at random for half an hour of flight and reports anything but smooth flying above the ground
// --floating looks for bridges, buildings and trees that hang in the air
// --flicker counts the pixels where two surfaces fight over which is in front
// --hands flies with real mouse and key events
// --fly times a flight through downtown and up over the city
// --window uses a visible 1920x1080 window, needed for true frame rates; without it Chrome runs hidden
import {serve} from './serve.mjs';
import {mkdir, writeFile, rm, readdir, copyFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';

const args = process.argv.slice(2), has = (n)=> args.includes('--' + n);
const arg = (n, value)=> has(n) ? args[args.indexOf('--' + n) + 1] : value;
const root = resolve(import.meta.dirname, '..'), out = join(root, 'shots'), name = arg('name', 'view');
const profile = join(arg('temp', tmpdir()), 'austin-bat-city-chrome-' + process.pid);
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

// x, height, z, yaw, pitch
const allViews = {
    start:    [-250, 95, 2350, .12, 0],
    roofs:    [-73, 95, 2011, -.81, 0],
    street:   [-420, 170, 1250, -.5, -.6],
    north:    [-520, 60, 1330, -.9, -.75],
    south:    [-470, 60, 1690, .3, -.7],
    top:      [-425, 170, 1290, -.31, -1.5],
    creek2:   [-1390, 45, 1290, 0, -.7],
    suburb:   [2600, 90, 3300, .8, -.25],
    hills:    [-4500, 330, -1800, .9, -.25],
    creek:    [330, 40, 1310, -.3, -.7],
    bridge:   [-560, 26, 1760, -.42, .02],
    under:    [-330, 4, 1520, 1.45, .04],
    congress: [-395, 22, 1230, -.31, .02],
    capitol:  [-75, 60, 250, -.31, -.05],
    skyline:  [-1500, 110, 1900, -.75, -.02],
    river:    [-2300, 40, 950, -1.35, 0],
    high:     [600, 1400, 3800, .25, -.42],
    campus:   [420, 150, -500, .4, -.12],
    tower:    [250, 95, -1090, .675, -.06],
    stadium:  [600, 130, -800, -.614, -.35],
    field:    [690, 105, -1230, -2.884, -.27],
    belfry:   [40, 130, -1225, -.794, -.08],
    west:     [2500, 400, -1500, 1.35, -.12],
};
const size = arg('size', '1920x1080').split('x').map(Number);
const views = arg('views') ? arg('views').split(',') : Object.keys(allViews);

const server = await serve();

const browser = spawn(chrome, ['--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--force_high_performance_gpu', '--window-size=1936,1167', '--window-position=0,0', '--disable-features=CalculateNativeWinOcclusion',
    ...(has('window') ? [] : ['--headless=new', '--enable-gpu', '--use-angle=d3d11']),
    ...(has('uncapped') ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
const port = await new Promise((done, fail)=>
{
    let text = '';
    browser.stderr.on('data', d=> { text += d; const m = text.match(/127\.0\.0\.1:(\d+)/); m && done(m[1]); });
    browser.on('exit', ()=> fail(new Error('Chrome did not start: ' + text)));
});
const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t=> t.type == 'page');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(done=> socket.onopen = done);
let id = 0;
const waiting = new Map, logs = [];
socket.onmessage = ({data})=>
{
    const m = JSON.parse(data);
    if (m.id) { waiting.get(m.id)(m); waiting.delete(m.id); }
    else if (m.method == 'Runtime.exceptionThrown') logs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    else if (m.method == 'Runtime.consoleAPICalled') logs.push(m.params.type + ': ' + m.params.args.map(a=> a.value ?? a.description).join(' '));
    else if (m.method == 'Log.entryAdded') logs.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
};
const send = (method, params={})=> new Promise(done=> { waiting.set(++id, done); socket.send(JSON.stringify({id, method, params})); });
const run = async (expression)=>
{
    const {result} = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
};
const sleep = (ms)=> new Promise(done=> setTimeout(done, ms));

const report = {};
try
{
    await mkdir(out, {recursive: true});
    await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {width: size[0], height: size[1], deviceScaleFactor: 1, mobile: false});
    await send('Page.navigate', {url: `http://127.0.0.1:${server.address().port}/?${arg('query', '')}`});
    const begin = Date.now();
    while (!await run('!!window.austin?.ready').catch(()=> false))
    {
        if (logs.some(l=> /Error/.test(l))) throw new Error('the page has an error');
        if (Date.now() - begin > 45000) throw new Error('the city did not load in 45 seconds');
        await sleep(200);
    }
    report.load = await run('austin.loadTimes');
    report.gpu = await run(`(()=> { const e = glContext.getExtension('WEBGL_debug_renderer_info'); return glContext.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : glContext.RENDERER); })()`);
    if (!has('hands')) await run(`document.getElementById('intro').style.display = 'none'`);
    if (has('soak')) report.soak = await run(`(()=>
    {
        // every update is the real one, only the steering is made up
        const random = new RandomGenerator(5), f = flyer, real = steerInput, result = {steps: 0, broken: 0, underground: 0, jolts: 0};
        let steer = vec2();
        steerInput = ()=> steer;
        for (let run = 0; run < 60; ++run)
        {
            Object.assign(f, {pos: vec3(random.float(-1500, 500), random.float(5, 160), random.float(-300, 1900)), yaw: random.float(6.28), pitch: 0, roll: 0, speed: 40, gliding: true});
            let last = f.pos.copy(), lastMove;
            for (let i = 0; i < 1800; ++i)
            {
                if (i % 50 == 0) steer = vec2(random.float(-1, 1), random.float(-.7, .45)).scale(random.float());
                updateFlight(1/60);
                ++result.steps;
                const p = f.pos, move = p.subtract(last);
                if (!(p.x + p.y + p.z + f.yaw + f.speed > -1e9)) ++result.broken;
                if (p.y < groundHeight(p.x, p.z) + .9) ++result.underground;
                if (i > 60 && move.distance(lastMove) > .12) ++result.jolts; // sideways or up, all at once
                last = p.copy(), lastMove = move;
            }
        }
        steerInput = real;
        return result;
    })()`);
    if (has('floating')) report.floating = await run(`(async ()=>
    {
        const result = {}, worst = (name, list, limit)=>
        {
            const bad = list.filter(o=> o.gap > limit).sort((a, b)=> b.gap - a.gap);
            result[name] = {of: list.length, floating: bad.length, worst: bad.slice(0, 12).map(o=> o.gap.toFixed(1) + ' m at ' + o.at.map(v=> v|0) + ' ' + (o.kind ?? ''))};
        };
        const g = (x, y)=> groundHeight(x, -y), {deckX: x, deckY: y, deckZ: z, deckQuads: q} = await loadBin('ground.bin');
        // bridges end where a section has a quad of its own; ends that meet another bridge may be up in the air
        const ends = [];
        for (let i = 0; i < q.length; i += 4) if (q[i+3] == q[i] + 3 && q[i] % 4 == 0 && q[i+1] == q[i] + 1) ends.push(q[i]);
        const at = (v)=> [(x[v] + x[v+1])/2, (y[v] + y[v+1])/2];
        const high = ends.map(v=> ({v, at: at(v), gap: max(z[v] - g(x[v], y[v]), z[v+1] - g(x[v+1], y[v+1]))})).filter(o=> o.gap > .5);
        const loose = high.filter(o=> { for (let v = 0; v < x.length; v += 4) if (abs(v - o.v) > 4 && abs(z[v] - o.gap - g(...o.at)) < 3 && hypot(at(v)[0] - o.at[0], at(v)[1] - o.at[1]) < 14) return false; return true; });
        result.bridgeEnds = {of: ends.length, high: high.length};
        worst('bridge ends', loose, .5);
        const corners = [];
        for (const i of ringFiles)
        {
            const d = await loadBin('buildings' + i + '.bin'), feet = buildingFeet(d);
            for (let n = 0; n < d.x.length; ++n)
            {
                const c = cos(d.angle[n]), s = sin(d.angle[n]); let low = 1e9;
                for (const u of [-1, 1]) for (const v of [-1, 1])
                    low = min(low, g(d.x[n] + u*d.hw[n]*c - v*d.hh[n]*s, d.y[n] + u*d.hw[n]*s + v*d.hh[n]*c));
                corners.push({gap: feet[n] - low, at: [d.x[n], d.y[n]]});
            }
        }
        worst('buildings', corners, 0);
        const trees = [];
        for (const i of [0, 1, 2])
        {
            const d = await loadBin('trees' + i + '.bin'); d.ground = treeGround(d);
            for (let n = 0; n < d.x.length; ++n) trees.push({gap: d.ground[n] - g(d.x[n], d.y[n]), at: [d.x[n], d.y[n]]});
        }
        worst('trees', trees, .8);
        // downtown and landmarks: pieces that share points, and whether their lowest point is on the ground or on another piece
        const d = await loadBin('downtown.bin'), low = new Map; let k = 0;
        for (let i = 0; i < d.run.length; ++i)
            for (let j = d.run[i]; j--; ++k)
            {
                const key = d.rnd[i] + ' ' + d.ground[i], o = low.get(key);
                if (!o || d.z[k] < o.z) low.set(key, {z: d.z[k], at: [d.x[k], d.y[k]], gap: d.z[k] - g(d.x[k], d.y[k])});
            }
        worst('downtown', [...low.values()], .5);
        const l = await loadBin('landmarks.bin');
        settleLandmarks(l);
        worst('landmarks', l.parts.filter(p=> p.name != 'bridge').map(p=>
        {
            // of the lowest points, the one highest over the ground
            const points = [...new Set(l.index.subarray(p.start, p.start + p.count))], low = points.reduce((a, v)=> min(a, l.z[v]), 1e9);
            return points.filter(v=> l.z[v] < low + 1).map(v=> ({gap: l.z[v] - g(l.x[v], l.y[v]), at: [l.x[v], l.y[v]], kind: p.name})).sort((a, b)=> b.gap - a.gap)[0];
        }), .5);
        return result;
    })()`);
    if (has('flicker'))
    {
        // the same picture with the depth buffer starting a little further out each time: the only thing that can change
        // is which of two surfaces in the same place is in front, and those flicker in flight
        report.flicker = {};
        for (const [name, v] of Object.entries({roofs: [-420, 170, 1250, -.5, -.6], congress: [-330, 190, 1500, -.31, -.28], downtown: [-900, 260, 1700, -.7, -.2], far: [-1800, 420, 3600, -.45, -.14], capitol: [-75, 160, 900, -.31, -.12], west: [2500, 400, -1500, 1.35, -.12], stadium: [420, 230, -560, -.63, -.35], tower: [250, 95, -1090, .675, -.06]}))
        {
            const [count, picture] = await run(`(async ()=>
            {
                setPaused(true);
                const w = 960, h = 540, c = new OffscreenCanvas(w, h), x = c.getContext('2d', {willReadFrequently: true}), shots = [];
                austin.view(${v}); flyer.speed = 0; await new Promise(r=> setTimeout(r, 1500));
                for (let i = 0; i < 6; ++i)
                {
nearScale = 1 + i*.031;
                    await new Promise(r=> requestAnimationFrame(()=> requestAnimationFrame(r)));
                    // one pixel in two, unfiltered
                    x.imageSmoothingEnabled = false;
                    x.drawImage(await createImageBitmap(await new Promise(r=> glCanvas.toBlob(r))), 0, 0, w, h);
                    shots.push(x.getImageData(0, 0, w, h).data);
                }
                let bad = 0;
                for (let k = 0; k < w*h*4; k += 4)
                {
                    let low = 999, high = 0;
                    for (const s of shots) { const g = s[k] + s[k+1] + s[k+2]; low = min(low, g); high = max(high, g); }
                    if (high - low > 60) ++bad, shots[0].set([255, 0, 255], k);
                }
                x.putImageData(new ImageData(shots[0], w, h), 0, 0);
                const data = new Uint8Array(await (await c.convertToBlob({type: 'image/jpeg', quality: .9})).arrayBuffer());
                let text = ''; for (const b of data) text += String.fromCharCode(b);
                nearScale = 1;
                return [bad, btoa(text)];
            })()`);
            report.flicker[name] = count;
            await mkdir(out, {recursive: true}); await writeFile(join(out, 'flicker_' + name + '.jpg'), Buffer.from(picture, 'base64'));
        }
    }
    if (has('hands'))
    {
        const mouse = (type, x, y, more={})=> send('Input.dispatchMouseEvent', {type, x, y, ...more});
        const key = (type, code, k, n)=> send('Input.dispatchKeyEvent', {type, code, key: k, windowsVirtualKeyCode: n});
        const state = async ()=> JSON.parse(await run(`JSON.stringify({x: flyer.pos.x|0, y: flyer.pos.y|0, z: flyer.pos.z|0, yaw: +flyer.yaw.toFixed(2), pitch: +flyer.pitch.toFixed(2), speed: flyer.speed|0, gliding: flyer.gliding, intro: document.getElementById('intro').className})`));
        const shot = async (name)=> writeFile(join(root, 'shots', name + '.jpg'), Buffer.from((await send('Page.captureScreenshot', {format: 'jpeg', quality: 88})).result.data, 'base64'));
        await mkdir(join(root, 'shots'), {recursive: true});
        const hands = report.hands = {};
        hands.start = await state(); await shot('hands_intro');
        await sleep(1500); hands.drifting = await state();
        const click = async (x, y)=> { await mouse('mousePressed', x, y, {button: 'left', buttons: 1, clickCount: 1}); await sleep(80); await mouse('mouseReleased', x, y, {button: 'left', clickCount: 1}); };
        const hold = async (code, k, n, time)=> { await key('rawKeyDown', code, k, n); await sleep(time); const s = await state(); await key('keyUp', code, k, n); return s; };
        await mouse('mouseMoved', 960, 540); await sleep(200); await mouse('mouseMoved', 1500, 540); await sleep(1500); hands.mouseRight = await state(); await shot('hands_turn');
        await mouse('mouseMoved', 960, 540); await sleep(800);
        hands.shift = await hold('ShiftLeft', 'Shift', 16, 1500);
        const button = async (button, buttons)=> { await mouse('mousePressed', 960, 540, {button, buttons, clickCount: 1}); await sleep(1500); const s = await state(); await mouse('mouseReleased', 960, 540, {button, clickCount: 1}); return s; };
        await sleep(2500); hands.cruise = await state(); hands.leftFaster = await button('left', 1); await sleep(2500); hands.rightSlower = await button('right', 2); await sleep(300); hands.stillGliding = await state();
        await sleep(2000); hands.beforeTap = await state(); await click(960, 540); hands.tapFaster = await state(); await sleep(900); hands.afterTap = await state();
        await key('rawKeyDown', 'Space', ' ', 32); await sleep(60); await key('keyUp', 'Space', ' ', 32); await sleep(900); hands.spaceStops = await state();
        await click(960, 540); await sleep(300); hands.clickStaysStopped = await state();
        await mouse('mouseMoved', 200, 900); await sleep(900); hands.mouseLeavesItAlone = await state(); await shot('hands_direct');
        await mouse('mousePressed', 900, 500, {button: 'left', buttons: 1, clickCount: 1});
        for (let i = 1; i <= 10; ++i) { await mouse('mouseMoved', 900 + i*30, 500 + i*8, {button: 'left', buttons: 1}); await sleep(30); }
        await sleep(100); await mouse('mouseReleased', 1200, 580, {button: 'left', clickCount: 1}); await sleep(200); hands.dragLooks = await state();
        hands.keyW = await hold('KeyW', 'w', 87, 1000); await sleep(800); hands.letGo = await state(); await sleep(400); hands.stays = await state();
        hands.keyD = await hold('KeyD', 'd', 68, 700); hands.keyE = await hold('KeyE', 'e', 69, 700); await sleep(700);
        await mouse('mouseWheel', 960, 540, {deltaX: 0, deltaY: -120}); await sleep(600); hands.wheel = await state();
        const box = JSON.parse(await run(`JSON.stringify((r=> [r.x, r.y, r.width, r.height])(document.querySelector('#day input').getBoundingClientRect()))`));
        await mouse('mouseMoved', box[0] + 5, box[1] + box[3]/2); await click(box[0] + box[2]*.77, box[1] + box[3]/2); await sleep(400);
        hands.slider = {...await state(), t: await run(`document.querySelector('#day input').value`)}; await shot('hands_dusk');
        await key('rawKeyDown', 'Space', ' ', 32); await sleep(60); await key('keyUp', 'Space', ' ', 32); await sleep(1500); hands.spaceGlides = await state();
        const escape = async ()=> { await key('rawKeyDown', 'Escape', 'Escape', 27); await sleep(60); await key('keyUp', 'Escape', 'Escape', 27); await sleep(700); return state(); };
        hands.escapeStops = await escape(); hands.escapeGlides = await escape(); await escape();
        // a picture by key and one by button
        await mkdir(profile + '/saved', {recursive: true});
        await send('Browser.setDownloadBehavior', {behavior: 'allow', downloadPath: resolve(profile, 'saved')});
        await key('rawKeyDown', 'KeyP', 'p', 80); await sleep(60); await key('keyUp', 'KeyP', 'p', 80); await sleep(2000);
        const spot = JSON.parse(await run(`JSON.stringify((r=> [r.x + r.width/2, r.y + r.height/2])(document.getElementById('picture').getBoundingClientRect()))`));
        await mouse('mouseMoved', ...spot); await click(...spot); await sleep(2000);
        const saved = (await readdir(profile + '/saved')).filter(f=> f.endsWith('.png'));
        hands.pictures = {...await state(), files: saved.join(' ')};
        if (saved[0]) await copyFile(profile + '/saved/' + saved[0], join(root, 'shots', 'saved.png'));
        for (const k in hands) hands[k] = Object.entries(hands[k]).map(([k, v])=> k + ' ' + v).join(', ');
    }
    if (has('fly'))
    {
        // a smooth path through the viewpoints, on the clock, whatever the frame rate
        await run(`austin.view(-250, 95, 2350, .12); 0`); await sleep(2500);
        report.fly = await run(`new Promise(done=>
        {
            const path = [[-250,95,2350],[-560,26,1760],[-480,30,1480],[-330,45,1000],[-150,60,500],[60,110,60],[250,150,-700],[100,190,-1300],[-900,300,-600],[-1500,200,900],[-600,500,2000],[600,1400,3800],[0,900,2500]];
            const at = (t)=> { const i = min(t|0, path.length-2), a = path[max(i-1,0)], b = path[i], c = path[i+1], d = path[min(i+2, path.length-1)], u = t - i;
                return vec3(...[0,1,2].map(k=> .5*(2*b[k] + (c[k]-a[k])*u + (2*a[k]-5*b[k]+4*c[k]-d[k])*u*u + (3*b[k]-a[k]-3*c[k]+d[k])*u*u*u))); };
            const gaps = [], start = performance.now(), long = 24000; let last = start, worst = 0, where = 0;
            const step = ()=>
            {
                const now = performance.now(), k = (now - start)/long; if (k >= 1) return finish();
                gaps.push(now - last); if (now - last > worst && k > .02) worst = now - last, where = k; last = now;
                const t = k*(path.length-1), p = at(t), q = at(min(t + .25, path.length-1)), d = q.subtract(p);
                if (d.length() > .1) austin.view(p.x, p.y, p.z, Math.atan2(-d.x, -d.z), clamp(d.y/d.length(), -.5, .3) - .05);
                requestAnimationFrame(step);
            };
            const finish = ()=> { gaps.splice(0, 3); const mean = gaps.reduce((a, b)=> a + b)/gaps.length, s = [...gaps].sort((a, b)=> a - b);
                done({frames: gaps.length, fps: +(1000/mean).toFixed(1), ms: +mean.toFixed(2), slowest1pct: +s[Math.floor(s.length*.99)].toFixed(1), worst: +worst.toFixed(1), worstAt: +where.toFixed(2), over20ms: gaps.filter(g=> g > 20).length}); };
            requestAnimationFrame(step);
        })`);
    }
    for (const view of has('floating') || has('soak') || has('fly') || has('hands') || has('flicker') ? [] : views)
    {
        await run(`austin.view(${allViews[view]})`);
        await sleep(view == views[0] ? 2500 : 500);
        if (has('time'))
            report[view] = await run(`new Promise(done=>
            {
                // every frame's length for two seconds, and what the engine sent
                const gaps = []; let last = performance.now(); const end = last + 2000;
                const step = ()=>
                {
                    const now = performance.now(); gaps.push(now - last); last = now;
                    if (now < end) return requestAnimationFrame(step);
                    gaps.shift(); const mean = gaps.reduce((a, b)=> a + b)/gaps.length; gaps.sort((a, b)=> a - b);
                    const sum = (set)=> austin.cityObjects[set].filter(o=> o.drawn).reduce((a, o)=> a + o.count, 0);
                    done({fps: +(1000/mean).toFixed(1), ms: +mean.toFixed(2), slowest1pct: +gaps[Math.floor(gaps.length*.99)].toFixed(1), buildings: sum('buildings'), trees: sum('trees')});
                };
                requestAnimationFrame(step);
            })`);
        const shot = await send('Page.captureScreenshot', {format: 'jpeg', quality: 88});
        await writeFile(join(out, `${name}_${view}.jpg`), Buffer.from(shot.result.data, 'base64'));
    }
}
catch (error) { report.error = error.message; process.exitCode = 1; }
report.logs = [...new Set(logs)].slice(0, 12);
console.log(JSON.stringify(report, null, 1));
await Promise.race([send('Browser.close'), sleep(3000)]);
server.close();
await sleep(700);
browser.kill();
await rm(profile, {recursive: true, force: true, maxRetries: 5}).catch(()=> {});
process.exit();
