// The look: every surface lights itself in linear color, then gets the same haze and tone curve
// Facades are drawn from position alone, so 620,000 buildings need no textures
// Adapted from the materials of the film Austin builds itself
'use strict';

///////////////////////////////////////////////////////////////////////////////
// the day: one table drives the sky, the haze and the sun, t is the film's clock from morning, 0, to night, 45

const dayTable = [ // t, zenith, horizon, glow round the sun, sun color, sun strength, azimuth, elevation
    [0,    .10, .22, .50,      .74, .58, .42,     1.2, .72, .36,   1, .74, .47,  6,   92, 13],
    [5,    .07, .21, .56,      .44, .52, .62,     1.1, .68, .34,   1, .77, .51,  8,  104, 16],
    [10,   .05, .18, .58,      .40, .50, .64,     1.1, .68, .34,   1, .79, .54,  9,  122, 20],
    [15,   .055, .18, .58,     .46, .50, .54,     .95, .64, .36,   1, .82, .58,  9,  165, 28],
    [20,   .07, .20, .56,      .46, .50, .52,     1, .66, .34,     1, .82, .57,  9,  197, 33],
    [24.6, .08, .20, .52,      .62, .53, .43,     1.2, .70, .32,   1, .75, .46,  8.6, 204, 27],
    [28.5, .07, .15, .42,      .66, .36, .16,     1.5, .60, .17,   1, .56, .24,  7.6, 252, 10],
    [31.5, .065, .12, .36,     .70, .29, .11,     1.8, .56, .12,   1, .43, .14,  6,  260, 5.5],
    [35,   .05, .072, .25,     .72, .25, .115,    1.7, .43, .095,  1, .34, .10,  1.6, 264, 2.2],
    [38,   .028, .042, .155,   .32, .125, .125,   .74, .21, .085,  1, .30, .10,  .12, 266, .5],
    [40.5, .01, .018, .072,    .105, .056, .102,  .22, .075, .055, 1, .3, .1,    0,  267, -3],
    [45,   .0065, .0125, .052, .062, .044, .086,  .09, .035, .034, 1, .3, .1,    0,  268, -6]];

// the values at a time of day, between two rows of the table
function dayAt(t)
{
    let i = 1;
    while (i < dayTable.length - 1 && dayTable[i][0] < t) ++i;
    const a = dayTable[i-1], b = dayTable[i], k = clamp((t - a[0]) / (b[0] - a[0]));
    const v = a.map((x, j)=> lerp(x, b[j], k)), ramp = (from, to)=> smoothStep(percent(t, from, to));
    const azimuth = v[14] * PI/180, elevation = v[15] * PI/180;
    return {
        uZen: vec3(v[1], v[2], v[3]), uHor: vec3(v[4], v[5], v[6]), uGlo: vec3(v[7], v[8], v[9]),
        uSun: vec3(v[10], v[11], v[12]).scale(v[13] / PI),
        uSunDir: vec3(sin(azimuth)*cos(elevation), sin(elevation), -cos(azimuth)*cos(elevation)),
        uDusk: t < 26.5 ? 0 : t < 29.5 ? lerp(0, .2, percent(t, 26.5, 29.5)) :
            t < 33 ? lerp(.2, .52, percent(t, 29.5, 33)) : lerp(.52, 1, percent(t, 33, 38)),
        uEve: ramp(24, 28.5), uNight: ramp(35, 40.5)};
}

///////////////////////////////////////////////////////////////////////////////
// shared by every surface

const commonCode = `
in vec3 vRel; // the place from the camera, which keeps its precision far from the world's middle
float aWhite(vec3 v)
{
    uvec3 q = floatBitsToUint(v + .5)*1664525u + 1013904223u;
    q.x += q.y*q.z; q.y += q.z*q.x; q.z += q.x*q.y;
    q ^= q >> 16u;
    q.x += q.y*q.z;
    return float(q.x)/4294967296.;
}
float aHash2(vec2 v)
{
    uvec2 q = uvec2(ivec2(v))*uvec2(1597334677u, 3812015801u);
    uint h = (q.x ^ q.y)*1597334677u;
    h ^= h >> 15u; h *= 2246822519u; h ^= h >> 13u;
    return float(h)/4294967296.;
}
float aNoise(vec2 v)
{
    vec2 i = floor(v), f = v - i;
    f = f*f*(3. - 2.*f);
    return mix(mix(aHash2(i), aHash2(i + vec2(1,0)), f.x),
        mix(aHash2(i + vec2(0,1)), aHash2(i + 1.), f.x), f.y);
}
float aFbm(vec2 v, int n)
{
    float s = 0., a = .5;
    for (int i = 0; i < n; ++i) { s += a*aNoise(v); v = mat2(1.6,1.2,-1.2,1.6)*v + 7.3; a *= .5; }
    return s/(1. - 2.*a*.5);
}
// the horizon's color toward d: at the day's end the side away from the sun turns to cool violet shade
vec3 aHorizon(vec3 d)
{
    float c = dot(d.xz, uSunDir.xz)/max(length(d.xz)*length(uSunDir.xz), .05);
    vec3 cool = uZen*1.25 + uHor*.16;
    return mix(uHor, cool, (1. - smoothstep(-.7, .45, c))*.92*uEve);
}
vec3 aSky(vec3 d)
{
    float up = max(d.y, 0.), s = max(dot(d, uSunDir), 0.);
    vec3 col = mix(aHorizon(d), uZen, clamp(up/(up + .17)*1.12, 0., 1.));
    return col + uGlo*(pow(s, 7.)*.2 + pow(s, 60.)*.45) +
        vec3(1, .46, .22)*exp(-11.*up)*uNight*.05;
}
// the haze lies in the valley and thins out upward, and lights up toward the sun
vec3 aHaze(vec3 col)
{
    vec3 v = vRel;
    float d = length(v);
    v /= d;
    float a = max(min(P.y, cameraPos.y), 0.)/450., b = max(max(P.y, cameraPos.y), 0.)/450.;
    b = a + max(b - a, .001);
    float f = 1. - exp(-d*uHaze*(exp(-a) - exp(-b))/(b - a));
    f = max(f, smoothstep(uEdge*.72, uEdge, d)); // the world has no visible border
    vec3 h = aHorizon(v) + uGlo*pow(max(dot(v, uSunDir), 0.), 6.)*.24 + vec3(1, .46, .22)*uNight*.046;
    return mix(col, h, f);
}
vec4 aFinish(vec3 col)
{
    col = max(col, 0.)*uExposure;
    col = col*(2.51*col + .03)/(col*(2.43*col + .59) + .14); // a film tone curve
    return vec4(pow(clamp(col, 0., 1.), vec3(1./2.2)), 1);
}
// one of the two shadow maps side by side in the texture, side is 0 or 1; four soft samples
float aShadowTap(vec3 q, float side, float bias)
{
    vec2 t = 1./vec2(textureSize(shadowMap, 0));
    q.x = (q.x + side)*.5;
    q.z -= bias;
    return (texture(shadowMap, q + vec3(-.4, -1.2, 0)*t.xyx) + texture(shadowMap, q + vec3(1.2, -.4, 0)*t.xyx) +
        texture(shadowMap, q + vec3(.4, 1.2, 0)*t.xyx) + texture(shadowMap, q + vec3(-1.2, .4, 0)*t.xyx))*.25;
}
// the sharp map near the camera runs into the wide one, and that fades out where shadows are too small to see
float aShadow()
{
    vec3 a = (uShadowNear*vec4(P, 1)).xyz*.5 + .5, b = (uShadowFar*vec4(P, 1)).xyz*.5 + .5;
    vec2 e = abs(a.xy - .5), g = abs(b.xy - .5);
    float near = 1. - smoothstep(.42, .49, max(e.x, e.y)), far = 1. - smoothstep(.38, .49, max(g.x, g.y)), s = 1.;
    if (near < 1. && far > 0.) s = mix(1., aShadowTap(b, 1., .00002), far);
    if (near > 0.) s = mix(s, aShadowTap(a, 0., .00003), near);
    return s;
}
// sunlight, light from the sky above and light bounced off the ground
vec3 aLight(vec3 n, float sh)
{
    vec3 sky = mix(uHor, uZen, .45)*1.15 + uGlo*.05;
    vec3 bounce = uHor*.22 + uSun*max(uSunDir.y, 0.)*.1;
    vec3 side = aHorizon(n + vec3(0, .001, 0))*.35;
    return uSun*max(dot(n, uSunDir), 0.)*sh + mix(bounce, sky, n.y*.5 + .5) + side*(1. - abs(n.y));
}
vec3 aFlatNormal()
{
    vec3 n = normalize(cross(dFdx(vRel), dFdy(vRel)));
    return dot(n, vRel) > 0. ? -n : n;
}
// how much of a pixel, w wide, is within h of the middle of a repeat, fading to the average far away
float aBand(float f, float h, float w)
{
    return mix(clamp((h - abs(f))/max(w, .0001) + .5, 0., 1.), 2.*h, smoothstep(.35, .9, w));
}
`;

// a vertex snippet is its declarations and the body of mainVertex, all of them pass on vRel
// where surfaces lie in one another they are told apart by pull, a move toward the camera by that share of the distance,
// too small to see but enough for one of them to always be in front
const makeShader = (fragment, declare='', body='')=> new Shader(commonCode + fragment,
    `out vec3 vRel;${declare}
void mainVertex(inout vec3 pos, inout vec3 normal)
{ float pull = 0.; ${body} vRel = pos - cameraPos; pos -= vRel*pull*uPull; }`,
    {...dayAt(0), uHaze: 0, uEdge: 1e5, uExposure: 1, uPull: 1,
        uShadowNear: new Matrix4, uShadowFar: new Matrix4});

///////////////////////////////////////////////////////////////////////////////
// buildings: vInfo is a random number, the kind, the ground's height and the roof's
// kinds: 0 house, 1 ordinary, 2 glass tower, 3 big and low, 4 trim, 5 crown

const cityCode = `
flat in vec4 vInfo;
flat in vec2 vAnchor; // a corner of the building, bays are counted from it
vec3 aPick(float r, vec3 a, vec3 b, vec3 c, vec3 d) { return r < .3 ? a : r < .55 ? b : r < .8 ? c : d; }
void mainImage(out vec4 c, vec2 uv)
{
    float rnd = vInfo.x, kind = floor(vInfo.y + .5), gz = vInfo.z, top = vInfo.w;
    vec3 n = aFlatNormal();
    bool roof = n.y > .25, house = kind < .5, glass = kind == 2., big = kind == 3., trim = kind == 4., crown = kind == 5.;
    float r1 = fract(rnd*17.31), r2 = fract(rnd*71.77), r3 = fract(rnd*131.73);
    vec2 q = P.xz - vAnchor;
    float s = q.x*n.z - q.y*n.x, zf = P.y - gz;

    // walls and roofs
    vec3 wall = r1 < .22 ? vec3(.47,.40,.30) : r1 < .42 ? vec3(.50,.49,.47) : r1 < .58 ? vec3(.34,.235,.165) :
        r1 < .76 ? vec3(.56) : r1 < .88 ? vec3(.27,.28,.29) : vec3(.38,.165,.105);
    if (glass) wall = r1 < .4 ? vec3(.13,.16,.19) : r1 < .62 ? vec3(.30,.32,.34) : vec3(.055,.068,.085);
    vec3 body = wall;
    if (roof)
        body = house ? aPick(r2, vec3(.125,.115,.108), vec3(.19,.17,.15), vec3(.25,.215,.18), vec3(.085,.083,.088)) :
            (r2 < .45 ? vec3(.50,.49,.46) : r2 < .75 ? vec3(.34,.325,.30) : vec3(.22,.212,.205))*
            (.72 + .5*aNoise(P.xz*.22));
    if (trim)
        body = top - gz > 45. ? aPick(r2, vec3(.17,.19,.21), vec3(.34,.35,.36), vec3(.06,.07,.085), vec3(.22,.20,.17)) :
            aPick(r2, vec3(.58,.57,.54), vec3(.40,.39,.37), vec3(.12,.125,.13), vec3(.50,.42,.32));
    if (crown) body = vec3(.30,.32,.34);

    // windows, by floor and bay
    float win = 0., hsh = .5, hs2 = .5, fv = .5, shop = 0.;
    if (!roof && !trim && !crown && top - P.y > .9)
    {
        float bay = r1*1.6 + 2.7, flr = r2*.5 + 3.4, u = s/bay + rnd*9., v = zf/flr;
        float wu = fwidth(u), wv = fwidth(v), blur = smoothstep(.35, .9, max(wu, wv));
        float fu = fract(u) - .5;
        fv = fract(v);
        hsh = mix(aWhite(vec3(floor(u), floor(v), rnd*913.)), .5, blur);
        hs2 = mix(aWhite(vec3(floor(u) + 51., floor(v), rnd*377.)), .5, blur);
        if (house)      win = aBand(fu, .2, wu)*aBand(fv - .55, .2, wv)*step(.45, hs2);
        else if (glass) win = aBand(fu, .462, wu)*aBand(fv - .5, r3 > .5 ? .465 : .4, wv);
        else if (r3 > .74) win = aBand(fu, .33, wu)*aBand(fv - .5, .44, wv);
        else if (r3 > .45) win = aBand(fu, .475, wu)*aBand(fv - .52, .25, wv);
        else            win = aBand(fu, r2*.25 + .24, wu)*aBand(fv - .52, .29, wv);
        if (big) win *= .15;
        if (kind < 2.5 && !house && zf > .35 && zf < 4.4 && top - gz > 5.5) // glazed ground floors
        {
            float w = s/5.2 + rnd*5.;
            shop = 1.;
            win = aBand(fract(w) - .5, .45, fwidth(w));
        }
    }
    vec3 pane = aPick(r2, vec3(.05,.13,.23), vec3(.04,.15,.185), vec3(.085,.125,.175), vec3(.03,.075,.15));
    pane = mix(pane, vec3(.12,.13,.13), hsh*.3);
    if (!glass) pane *= .75;

    // lit, then the sky and the sun in the glass
    float sh = aShadow();
    if (!roof) body *= mix(.8, 1., smoothstep(0., 6., zf));
    vec3 light = aLight(n, sh), col = body*light;
    if (win > 0.)
    {
        vec3 e = normalize(P - cameraPos), wobble = (vec3(hsh, hs2, fract(hsh*7.)) - .5)*.05;
        vec3 r = reflect(e, normalize(n + wobble));
        r.y = abs(r.y);
        float fresnel = mix(glass ? .5 : .16, 1., pow(1. - max(dot(-e, n), 0.), 4.));
        vec3 g = pane*light*.6 + aSky(r)*fresnel*(glass ? mix(vec3(.85), pane*4., .3) : vec3(.7,.66,.62));
        g += uSun*pow(max(dot(r, uSunDir), 0.), 500.)*8.*sh;
        // lights come on at dusk, whole floors dark or busy
        float full = aWhite(vec3(rnd*517., floor(zf/(r2*.5 + 3.4)), 7.));
        float on = step(full > .66 ? .46 : .84, hsh)*(hs2*hs2*1.3 + .42)*(fv*.75 + .45);
        vec3 lamp = hs2 < .34 ? vec3(1,.43,.13) : hs2 < .7 ? vec3(1,.6,.27) : hs2 < .9 ? vec3(1,.78,.52) : vec3(.72,.86,1);
        g += lamp*uDusk*sqrt(uDusk)*mix(on, .8, shop);
        col = mix(col, g, win);
    }
    if (house) col += vec3(1,.6,.27)*uNight*step(.62, rnd)*.05;
    col += body*vec3(1.9,.95,.4)*exp(-max(zf, 0.)/8.)*uDusk*(roof ? 0. : .11); // street light on the lower floors
    if (crown && !roof) col += (r3 < .45 ? vec3(1,.74,.46) : vec3(.7,.84,1))*uDusk*.5;
    c = aFinish(aHaze(col));
}`;

// a simple building is one instance of the same ten points: t.x is 0 at the foot, 1 at the eaves and 2 on the
// ridge, t.y the ridge's end; the instance's matrix has its place, its two half sizes and its turn
const buildingShader = makeShader(cityCode, 'flat out vec4 vInfo;flat out vec2 vAnchor;', `
    vInfo = instanceData;
    vAnchor = m3.xz;
    float gz = instanceData.z, top = instanceData.w, h = top - gz;
    float eave = instanceData.y < .5 ? min(max(h*.62, 2.4), h) : h;
    if (t.x > 1.5)
    {
        float a = length(m0.xyz), b = length(m2.xyz);
        pos = m3.xyz + m0.xyz/a*t.y*max(a - b*.9, a*.12);
        pos.y = top;
    }
    else pos.y = t.x < .5 ? m3.y : gz + eave; // the matrix has how far down its walls go
    pull = fract(instanceData.x*7.3)*.0003;`);

// downtown carries the same four numbers in its points, and the corner in its color's four bytes, in quarter meters
const downtownShader = makeShader(cityCode, 'flat out vec4 vInfo;flat out vec2 vAnchor;', `
    vInfo = vec4(t.x, t.y, n.x, n.y);
    pull = n.z;
    normal = vec3(0,1,0);
    vec4 b = floor(c*255. + .5);
    vAnchor = vec2(b.x + b.y*256., b.z + b.w*256.)*.25 - 8192.;
    vertexColor = vec4(1);`);

///////////////////////////////////////////////////////////////////////////////
// landmarks: colored points with real normals, t.y is the height of its ground
// t.x is how metallic it is plus 2 for every 1/50 of its own light, the color's alpha is whether it has windows plus
// 2 for every kind of light: 0 warm, 1 the UT Tower's floodlights, 2 white, 3 turf, 4 burnt orange, 5 the windows lit when
// the tower is orange, 6 those lit until then, 7 a crowd in its seats

const landmarkShader = makeShader(`
in vec4 vCol;
in vec2 vMat;
flat in vec3 vLit; // windows, kind of light, brightness
void mainImage(out vec4 c, vec2 uv)
{
    vec3 n = normalize(N), col = vCol.rgb*vCol.rgb, e = normalize(P - cameraPos);
    if (dot(n, e) > 0.) n = -n;
    float metal = vMat.x, win = 0., hsh = 0.;
    if (vLit.x > .5 && abs(n.y) < .5)
    {
        vec3 f = aFlatNormal();
        float u = (P.x*f.z - P.z*f.x)/3.1, v = (P.y - vMat.y)/3.55;
        win = aBand(fract(u) - .5, .4, fwidth(u))*aBand(fract(v) - .5, .36, fwidth(v));
        hsh = aWhite(vec3(floor(u), floor(v), 3.));
    }
    float kind = vLit.y, up = P.y - vMat.y, tower = smoothstep(.5, .95, uNight), show = 1.;
    vec3 lamp = vec3(1,.74,.46);
    if (kind == 1.)
    {
        lamp = mix(vec3(1,.66,.34), vec3(1,.165,0), tower);
        float side = (max(n.x*.62 + n.z*.3, 0.) + .42)*(1. - max(up - 18., 0.)/50.*.45);
        show = (tower*1.35 + .25)*max(side, step(67.5, up)*.85);
    }
    else if (kind == 2.) lamp = vec3(.42,.41,.4);
    else if (kind == 3.)
    {
        lamp = vec3(.1,.34,.05);
        float worn = mix(.5, aFbm(P.xz*.45, 4), 1. - smoothstep(.5, 2., length(fwidth(P.xz)))) + .5;
        show = worn;
        col *= worn;
    }
    else if (kind == 4.) lamp = vec3(1,.22,.015);
    else if (kind == 5.) { lamp = vec3(.72,.88,1); show = tower; }
    else if (kind == 6.) show = 1. - tower;
    else if (kind == 7.)
    {
        // a person to a seat; from far away, where they are smaller than a pixel, their average
        vec3 q = vec3(P.xz/.95, up/.62);
        float who = aWhite(floor(q)), far = smoothstep(.4, 1.3, max(length(fwidth(q.xy)), fwidth(q.z)));
        lamp = who < .22 ? vec3(.03,.025,.03) : who < .66 ? vec3(.66,.155,.004) : who < .76 ? vec3(.8,.3,.06) :
            who < .9 ? vec3(.62,.58,.54) : who < .96 ? vec3(.26,.15,.1) : vec3(.1,.13,.26);
        lamp = mix(lamp, vec3(.48,.2,.11), far);
        col = lamp;
        show = 1. - up/60.*.45;
    }
    float sh = aShadow();
    vec3 r = reflect(e, n);
    r.y = abs(r.y);
    float fresnel = pow(1. - max(dot(-e, n), 0.), 4.);
    vec3 light = aLight(n, sh), sky = aSky(r) + uSun*pow(max(dot(r, uSunDir), 0.), 200.)*4.*sh;
    vec3 lit = mix(col*light, sky*mix(col*2.2, vec3(1), fresnel), metal*.8);
    vec3 glass = vec3(.03,.045,.06)*light + sky*mix(.25 + metal*.3, 1., fresnel);
    glass += vec3(1,.66,.34)*uDusk*step(.72, hsh);
    c = aFinish(aHaze(mix(lit, glass, win) + lamp*vLit.z*show*uDusk*1.25));
}`, 'out vec4 vCol;out vec2 vMat;flat out vec3 vLit;', `
    float light = floor(t.x/2.), kind = floor(c.a*255. + .5), up = pos.y - t.y;
    vLit = vec3(mod(kind, 2.), floor(kind/2.), light/50.);
    vCol = c; vMat = vec2(t.x - light*2., t.y); vertexColor = vec4(1);
    if (kind > 3. && up < 1.) pull = max(up - .8, 0.)*.007; /* the paint on the field lies in thin layers */`);

///////////////////////////////////////////////////////////////////////////////
// the ground: three aerial photos, sharper toward downtown; the engine's color, glow and normal map slots hold them

// bridge is 1 on a bridge, which is all street whatever the photo has there
const groundCode = `
vec4 aPhoto(sampler2D map, vec3 area) { return texture(map, (P.xz - area.xy)/area.z + .5); }
float aInside(vec3 area)
{
    vec2 q = abs(P.xz - area.xy);
    return 1. - smoothstep(area.z*.42, area.z*.49, max(q.x, q.y));
}
vec3 aGround(float bridge)
{
    const vec3 A = vec3(0, 0, 80000), B = vec3(-500, 500, 16384), D = vec3(-300, 1150, 4096);
    float inB = aInside(B), inC = aInside(D);
    vec4 d = aPhoto(tex, D), b = aPhoto(emissiveTex, B);
    vec3 col = mix(mix(aPhoto(normalTex, A).rgb, b.rgb, inB), d.rgb, inC);
    col = pow(col, vec3(2.2));
    float dist = length(vRel);
    // the sharper two photos' alpha holds the streets, which get crisp edges and an even surface close up
    float road = (1. - mix(b.a, d.a, inC))*2., w = max(fwidth(road), .02), street = clamp((road - .5)/w + .5, 0., 1.);
    float close = inB*(1. - smoothstep(400., 2200., dist));
    float kerb = clamp((.13 - abs(road - .42))/w + .5, 0., 1.);
    col = mix(col, vec3(.40,.38,.34)*(.8 + .4*aNoise(P.xz*.5)), kerb*close*.3*(1. - bridge));
    col = mix(col, vec3(.105,.103,.102)*(.75 + .5*aNoise(P.xz*.12)), max(street*close, bridge)*.8);
    // the photo is a meter a pixel at best, so close up some grain stands in for what it lacks
    float near = 1. - smoothstep(60., 500., dist);
    return col*(1. + near*(aNoise(P.xz*1.7) + aNoise(P.xz*.45) - 1.)*.45);
}`;
const groundShader = makeShader(groundCode + `
void mainImage(out vec4 c, vec2 uv)
{
    c = aFinish(aHaze(aGround(0.)*aLight(normalize(N), aShadow())));
}`);

// bridge decks: street on top, concrete at the sides
// vDeck is how far across and along it is in meters, how much of it is bridge and not yet street, and how clear its lines are
const deckShader = makeShader(groundCode + `
in vec4 vDeck;
float aLine(float x, float at, float h)
{
    float w = max(fwidth(x), .001);
    return clamp((h - abs(abs(x) - at))/w + .5, 0., 1.)*min(1., 2.*h/w);
}
void mainImage(out vec4 c, vec2 uv)
{
    vec3 n = aFlatNormal(), col = vec3(.4,.385,.355)*(.85 + .3*aNoise(vec2(P.x + P.z, P.y*2.)*.6));
    if (n.y > .5)
    {
        col = aGround(vDeck.z);
        if (vDeck.w > 0.)
        {
            // sidewalks of concrete slabs, two yellow lines in the middle, white ones between the lanes
            float x = vDeck.x, y = vDeck.y, wx = max(fwidth(x), .001), wy = fwidth(y);
            float walk = clamp((abs(x) - 7.6)/wx + .5, 0., 1.);
            vec3 slab = vec3(.33,.315,.29)*(.85 + .3*aNoise(P.xz*.8))*(1. - .35*aBand(fract(y/2.4) - .5, .02, wy/2.4));
            col = mix(col, slab, walk*vDeck.w);
            col = mix(col, vec3(.5,.33,.05), aLine(x, .2, .08)*vDeck.w*.8);
            col = mix(col, vec3(.55), aLine(x, 3.8, .08)*aBand(fract(y/12.) - .5, .15, wy/12.)*vDeck.w*.8);
            col = mix(col, vec3(.2,.19,.175), aLine(x, 7.6, .15)*vDeck.w);
        }
    }
    c = aFinish(aHaze(col*aLight(n, aShadow())));
}`, 'out vec4 vDeck;', 'vDeck = vec4(t, c.xy); vertexColor = vec4(1); pull = .0004;');

const waterShader = makeShader(`
void mainImage(out vec4 c, vec2 uv)
{
    vec3 v = P - cameraPos;
    float d = length(v);
    v /= d;
    // ripples, calmer far away where they are smaller than a pixel
    vec2 q = P.xz*.16 + iTime*vec2(.25, .1), k = P.xz*.55 - iTime*vec2(.3, .5);
    vec2 w = vec2(aNoise(q) - aNoise(q + vec2(.8, 0)), aNoise(q + 9.) - aNoise(q + vec2(9, 9.8))) +
        .6*vec2(aNoise(k) - aNoise(k + vec2(.7, 0)), aNoise(k + 5.) - aNoise(k + vec2(5, 5.7)));
    vec3 n = normalize(vec3(w.x, 1., w.y)*vec3(.11*exp(-d/900.) + .012, 1, .11*exp(-d/900.) + .012));
    vec3 r = reflect(v, n);
    r.y = abs(r.y) + .01;
    float f = .03 + .97*pow(1. - max(dot(-v, n), 0.), 5.), sh = aShadow();
    vec3 col = vec3(.016,.05,.052)*aLight(vec3(0,1,0), sh);
    col += aSky(normalize(r))*f + uSun*pow(max(dot(normalize(r), uSunDir), 0.), 350.)*3.*sh*f*4.;
    c = aFinish(aHaze(col));
}`);

const treeShader = makeShader(`
in float vRand;
in float vHigh;
void mainImage(out vec4 c, vec2 uv)
{
    vec3 n = normalize(normalize(N) + (vec3(aNoise(P.xz*1.9 + P.y), aNoise(P.zy*2.1), aNoise(P.xy*1.7)) - .5)*
        1.3*(1. - smoothstep(100., 900., length(vRel))));
    // clumps of leaves, lighter on top, dark where it is hidden inside
    float leaf = mix(.5*(aNoise(P.xz*2.7 + P.y*1.3) + aNoise(P.zy*3.1 + P.x)), .5, smoothstep(60., 400., length(vRel)));
    vec3 col = mix(vec3(.028,.060,.018), vec3(.075,.105,.030), vRand)*mix(.45, 1.35, vHigh)*(.45 + 1.1*leaf)*1.25;
    c = aFinish(aHaze(col*aLight(n, aShadow())));
}`, 'out float vRand;out float vHigh;', 'vRand = fract(m3.x*.137 + m3.z*.311); vHigh = clamp(p.y*.5 + .5, 0., 1.);');

const skyShader = makeShader(`
void mainImage(out vec4 c, vec2 uv)
{
    vec3 d = normalize(P - cameraPos), col = aSky(d);
    float s = max(dot(d, uSunDir), 0.), k = 1./(max(d.y, .03) + .06);
    // high thin streaks and a lower deck of broken clouds, brighter toward the sun
    vec2 q = vec2(d.x, -d.z)*k;
    float thin = smoothstep(.48, .8, aFbm(q*vec2(.8, 2)*1.05 + iTime*.004, 6))*smoothstep(.02, .16, d.y);
    col = mix(col, uGlo*(s*.7 + .2) + aHorizon(d)*.5, thin*.62);
    q = q*.8 + iTime*.005 + 3.7;
    float c1 = aFbm(q, 6), c2 = aFbm(q + vec2(uSunDir.x, -uSunDir.z)*.13, 6);
    float body = smoothstep(.54, .68, c1)*smoothstep(.035, .14, d.y);
    vec3 bright = uGlo*(s*s*.9 + .4) + uHor*.62, dark = uHor*.4 + uZen*.55;
    col = mix(col, mix(dark, bright, clamp((c1 - c2)*5. + .42, 0., 1.)), body*.8);
    col += uSun*(smoothstep(.99990, .99996, s)*12. + pow(s, 900.)*.5)*(1. - body*.8);
    c = aFinish(mix(aHorizon(d) + uGlo*pow(s, 6.)*.24, col, smoothstep(-.005, .05, d.y)));
}`);

const allShaders = [buildingShader, downtownShader, landmarkShader, groundShader, deckShader, waterShader, treeShader, skyShader];
const setShaderUniform = (name, value)=> allShaders.forEach(shader=> shader.setUniform(name, value));
