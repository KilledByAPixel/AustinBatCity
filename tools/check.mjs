// Opens the page in Chrome, visits set viewpoints, and saves screenshots and frame times to shots/
//   node tools/check.mjs [--soak] [--fly] [--hands] [--window] [--uncapped] [--query "radius=40&t=30"] [--views bridge,capitol] [--name run] [--time]
// --soak steers at random for half an hour of flight and reports any time spent inside something solid
// --hands flies with real mouse and key events
// --fly times a flight through downtown and up over the city
// --window uses a visible 1920x1080 window, needed for true frame rates; without it Chrome runs hidden
import {serve} from './serve.mjs';
import {mkdir, writeFile, rm} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';

const args = process.argv.slice(2), has = (n)=> args.includes('--' + n);
const arg = (n, value)=> has(n) ? args[args.indexOf('--' + n) + 1] : value;
const root = resolve(import.meta.dirname, '..'), out = join(root, 'shots'), name = arg('name', 'view');
const profile = join(arg('temp', tmpdir()), 'austin-fly-chrome-' + process.pid);
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

// x, height, z, yaw, pitch
const allViews = {
    start:    [-250, 95, 2350, .12, 0],
    bridge:   [-560, 26, 1760, -.42, .02],
    under:    [-330, 4, 1520, 1.45, .04],
    congress: [-395, 22, 1230, -.31, .02],
    capitol:  [-75, 60, 250, -.31, -.05],
    skyline:  [-1500, 110, 1900, -.75, -.02],
    river:    [-2300, 40, 950, -1.35, 0],
    high:     [600, 1400, 3800, .25, -.42],
    campus:   [420, 150, -500, .4, -.12],
    west:     [2500, 400, -1500, 1.35, -.12],
};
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
    await send('Emulation.setDeviceMetricsOverride', {width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false});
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
        const random = new RandomGenerator(5), f = flyer, real = steerInput, result = {inside: 0, deepest: 0, low: 0, bad: 0, under: 0, stuck: 0, steps: 0, where: []};
        let steer = vec2();
        steerInput = ()=> steer;
        for (let run = 0; run < 60; ++run)
        {
            Object.assign(f, {pos: vec3(random.float(-1500, 500), random.float(20, 160), random.float(-300, 1900)), yaw: random.float(6.28), pitch: 0, roll: 0, speed: 40});
            if (roofHeight(f.pos.x, f.pos.z) > f.pos.y - 10) f.pos.y = roofHeight(f.pos.x, f.pos.z) + 20;
            let last = f.pos.copy(), held = 0;
            for (let i = 0; i < 1800; ++i)
            {
                if (i % 50 == 0) steer = vec2(random.float(-1, 1), random.float(-.7, .45)).scale(random.float());
                updateFlight(1/60);
                ++result.steps;
                const p = f.pos, deep = roofHeight(p.x, p.z) - p.y, b = congressBridge;
                if (!(p.x + p.y + p.z + f.yaw + f.speed > -1e9)) ++result.bad;
                if (deep > 0) { ++result.inside; if (deep > result.deepest) result.deepest = deep, result.where = [run, i, p.x|0, p.y|0, p.z|0]; }
                if (p.y < groundHeight(p.x, p.z) + 1) ++result.low;
                if (hypot(p.x - b.x, p.z + b.y) < 20 && p.y < 8) ++result.under;
                if (i % 120 == 119) { if (p.distance(last) < 12) { ++result.stuck; result.longestStuck = max(result.longestStuck|0, held += 2); } else held = 0; last = p.copy(); }
            }
        }
        // straight at the middle of the bridge from the water: it must come out the other side below the deck
        Object.assign(f, {pos: vec3(-330, 4, 1520), yaw: 1.26, pitch: 0, roll: 0, speed: 30}); steer = vec2();
        const b = congressBridge, side = ()=> (f.pos.x - b.x)*cos(b.rot) + (-f.pos.z - b.y)*sin(b.rot);
        result.bridge = [b.x|0, -b.y|0, +b.rot.toFixed(2)];
        result.bridgeRun = {before: side()|0, highest: 0};
        for (let i = 0; i < 480; ++i) { updateFlight(1/60); if (abs(side()) < 13) result.bridgeRun.highest = max(result.bridgeRun.highest, +f.pos.y.toFixed(1)); }
        result.bridgeRun.after = side()|0;
        steerInput = real;
        return result;
    })()`);
    if (has('hands'))
    {
        const mouse = (type, x, y, more={})=> send('Input.dispatchMouseEvent', {type, x, y, ...more});
        const key = (type, code, k, n)=> send('Input.dispatchKeyEvent', {type, code, key: k, windowsVirtualKeyCode: n});
        const state = async ()=> JSON.parse(await run(`JSON.stringify({x: flyer.pos.x|0, y: flyer.pos.y|0, z: flyer.pos.z|0, yaw: +flyer.yaw.toFixed(2), pitch: +flyer.pitch.toFixed(2), speed: flyer.speed|0, intro: document.getElementById('intro').className})`));
        const shot = async (name)=> writeFile(join(root, 'shots', name + '.jpg'), Buffer.from((await send('Page.captureScreenshot', {format: 'jpeg', quality: 88})).result.data, 'base64'));
        await mkdir(join(root, 'shots'), {recursive: true});
        const hands = report.hands = {};
        hands.start = await state(); await shot('hands_intro');
        await sleep(1500); hands.drifting = await state();
        await mouse('mouseMoved', 960, 540); await mouse('mouseMoved', 1500, 540); await sleep(1500); hands.mouseRight = await state(); await shot('hands_turn');
        await mouse('mouseMoved', 960, 150); await sleep(1500); hands.mouseUp = await state();
        await mouse('mouseMoved', 960, 540); await sleep(800);
        await mouse('mousePressed', 960, 540, {button: 'left', buttons: 1, clickCount: 1}); await sleep(1500); hands.boost = await state();
        await mouse('mouseReleased', 960, 540, {button: 'left', clickCount: 1});
        await key('rawKeyDown', 'ShiftLeft', 'Shift', 16); await sleep(2500); hands.brake = await state(); await key('keyUp', 'ShiftLeft', 'Shift', 16);
        await key('rawKeyDown', 'KeyA', 'a', 65); await sleep(1500); hands.keyA = await state(); await key('keyUp', 'KeyA', 'a', 65);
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
    for (const view of has('soak') || has('fly') || has('hands') ? [] : views)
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
