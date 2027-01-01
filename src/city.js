// Turns the loaded numbers into meshes
'use strict';

const cityObjects = {buildings: [], trees: []}; // the tiled sets, for the stats
let photoTextures;

// draws a shared shader's surface: it lights itself, so the engine adds nothing
function addSurface(pos, mesh, shader, order, texture)
{
    const o = new EngineObject3D(pos, mesh, texture);
    o.shader = shader;
    o.emissive = 1;
    o.renderOrder = order; // near and tall things first, so what they hide is skipped
    return o;
}

/** A tile of many instances, skipped by its own sphere when out of view or too far to see */
// draws many tiles as one engine object: the city has thousands of them, and the engine's own work for each object,
// every frame and in view or not, took longer than drawing the ones in view
class TileSet extends EngineObject3D
{
    constructor(shader, order)
    {
        super();
        this.shader = shader;
        this.emissive = 1;
        this.renderOrder = order;
        this.radius = Infinity;
        this.groups = [];
    }

    // each group has the same things twice: in small tiles, and all in one for when it is further away than far,
    // as what takes the time is how many separate draws there are and not how much is in them
    addGroup(whole, tiles, far) { this.groups.push({whole, tiles, far}); }

    render3D()
    {
        const from = shadowDrawing ? shadowDrawing.center : render3D.camera.pos;
        for (const {whole, tiles, far} of this.groups)
        {
            const c = whole.center;
            if (!render3DSphereVisible(c.x, c.y, c.z, whole.reach)) continue;
            if (hypot(c.x - from.x, c.y - from.y, c.z - from.z) - whole.reach > far) whole.render3D();
            else for (const tile of tiles) tile.render3D();
        }
    }
}

const smallestAngle = .0016; // under two pixels
class InstancedTile extends InstancedMesh3D
{
    constructor(mesh, count, center, reach, maxDistance)
    {
        super(mesh, count);
        engineObjects.pop(); // its TileSet draws it, not the engine
        this.radius = Infinity; // culled here instead, the engine's sphere is around the world's middle
        this.center = center;
        this.reach = reach;
        this.maxDistance = maxDistance;
    }

    render3D()
    {
        const c = this.center, map = shadowDrawing, far = c.distance(map ? map.center : render3D.camera.pos);
        const reachable = (map && this.meshNear ? map.trees : this.maxDistance) + this.reach > far;
        if (!(this.drawn = reachable && render3DSphereVisible(c.x, c.y, c.z, this.reach))) return;
        if (this.sizes)
        {
            // biggest first, down to the ones too small to see, whose roofs are in the photo on the ground anyway
            const smallest = map ? map.smallest : max(0, far - this.reach)*smallestAngle;
            let a = 0, b = this.maxCount;
            while (a < b) { const mid = a + b >> 1; this.sizes[mid] > smallest ? a = mid + 1 : b = mid; }
            this.count = a;
            if (!a) return this.drawn = false;
        }
        if (this.meshNear) this.mesh = map != shadowMaps[1] && far < treesNear ? this.meshNear : treeMesh;
        super.render3D();
    }
}

///////////////////////////////////////////////////////////////////////////////
// simple buildings, one instance each

// a box with a ridge along its top: flat on a flat roof, raised on a house; see buildingShader
const buildingMesh = (()=>
{
    const floats = new Float32Array(10*RENDER3D_VERTEX_FLOATS), ints = new Uint32Array(floats.buffer);
    const put = (i, x, y, z, level, end)=>
        meshWriteVertex(floats, ints, i*RENDER3D_VERTEX_FLOATS, x, y, z, 0, 1, 0, level, end, 0xffffffff);
    [[-1,1], [1,1], [1,-1], [-1,-1]].forEach(([x, z], i)=> { put(i, x, 0, z, 0, 0); put(i+4, x, 1, z, 1, 0); });
    put(8, -.5, 1, 0, 2, -1);
    put(9,  .5, 1, 0, 2, 1);
    const quads = [[0,1,5,4], [1,2,6,5], [2,3,7,6], [3,0,4,7], [4,5,9,8], [6,7,8,9]];
    const indices = quads.flatMap(([a, b, c, d])=> [a, b, c, a, c, d]).concat([5,6,9, 7,4,8]);
    return new Mesh().setVertexData(floats, new Uint16Array(indices));
})();

let buildingTiles, treeTiles;
function buildBuildings(data)
{
    buildingTiles ||= new TileSet(buildingShader, 2);
    const size = data.tile, wide = 3, far = 4000, groups = new Map;
    data.foot = buildingFeet(data);
    const sizeOf = (n)=> max(data.height[n], min(data.hw[n], data.hh[n])*2);
    let i = 0;
    for (const [tx, ty, count] of data.tiles)
    {
        const key = floor(tx/wide) + ',' + floor(ty/wide), list = Array.from({length: count}, (_, j)=> i + j);
        i += count;
        groups.has(key) || groups.set(key, {all: [], tiles: []});
        groups.get(key).all.push(...list);
        groups.get(key).tiles.push(buildingTile(data, list, sizeOf, vec3((tx + .5)*size, 60, -(ty + .5)*size), size*.75));
    }
    for (const [key, {all, tiles}] of groups)
    {
        const [gx, gy] = key.split(',').map(Number), center = vec3((gx + .5)*size*wide, 60, -(gy + .5)*size*wide);
        const seen = all.filter(n=> sizeOf(n) > far*smallestAngle);
        seen.length && buildingTiles.addGroup(buildingTile(data, seen, sizeOf, center, size*wide*.75), tiles, far);
        cityObjects.buildings.push(...tiles);
    }
    for (let n = 0; n < data.x.length; ++n)
        solidBox(data.x[n], -data.y[n], data.hw[n], data.hh[n], cos(data.angle[n]), -sin(data.angle[n]), data.ground[n] + data.height[n]);
}

// how far down each building's walls go: under its lowest corner, as many stand on slopes
function buildingFeet(data)
{
    return Float32Array.from(data.x, (x, i)=>
    {
        const y = data.y[i], c = cos(data.angle[i]), s = sin(data.angle[i]), a = data.hw[i], b = data.hh[i];
        const g = (u, v)=> groundHeight(x + u*c - v*s, -y - u*s - v*c);
        return min(data.ground[i] - 2, g(a, b), g(-a, b), g(a, -b), g(-a, -b)) - .5;
    });
}

function buildingTile(data, list, sizeOf, center, reach)
{
    const count = list.length, set = new InstancedTile(buildingMesh, count, center, reach, 1e9);
    list.sort((a, b)=> sizeOf(b) - sizeOf(a));
    set.sizes = Float32Array.from(list, sizeOf);
    const m = set.matrixData, info = set.dataValues = new Float32Array(count*4);
    for (let j = 0; j < count; ++j)
    {
        const i = list[j], k = j*16, a = data.angle[i], c = cos(a), s = sin(a), hw = data.hw[i], hh = data.hh[i];
        m[k] = c*hw;  m[k+1] = 0; m[k+2] = -s*hw; m[k+3] = 0;
        m[k+4] = 0;   m[k+5] = 1; m[k+6] = 0;     m[k+7] = 0;
        m[k+8] = s*hh; m[k+9] = 0; m[k+10] = c*hh; m[k+11] = 0;
        m[k+12] = data.x[i]; m[k+13] = data.foot[i]; m[k+14] = -data.y[i]; m[k+15] = 1;
        info[j*4] = fract(data.x[i]*.7131 + data.y[i]*.3917); // a random number of its own, from its place
        info[j*4+1] = data.kind[i];
        info[j*4+2] = data.ground[i];
        info[j*4+3] = data.ground[i] + data.height[i];
    }
    set.markDataDirty(0, count);
    return set;
}
const fract = (x)=> x - floor(x);

///////////////////////////////////////////////////////////////////////////////
// trees, a ball of leaves each, and a bunch of balls on a trunk close up

const treeMesh = treeBall(6);
function treeBall(sides)
{
    const points = [vec3(0,-1,0)], indices = [];
    for (const [r, y] of [[.95, -.25], [.72, .62]])
        for (let i = 0; i < sides; ++i)
            points.push(vec3(cos(i/sides*2*PI)*r, y, sin(i/sides*2*PI)*r));
    points.push(vec3(0,1,0));
    for (let i = 0; i < sides; ++i)
    {
        const a = 1 + i, b = 1 + (i+1)%sides;
        indices.push(0, a, b, a, a+sides, b, b, a+sides, b+sides, a+sides, 1+2*sides, b+sides);
    }
    return new Mesh().addTriangles(points, indices, points.map(p=> p.normalize()));
}
const treeMeshNear = (()=>
{
    const mesh = buildCylinder(.16, 1.4, 5).transform(buildMatrix(vec3(0, -.75, 0))), random = new RandomGenerator(7);
    for (let i = 0; i < 8; ++i)
    {
        const a = i*2.4, r = i ? .56 : 0, size = random.float(.42, .6);
        mesh.combine(treeBall(7), buildMatrix(vec3(cos(a)*r, i ? random.float(-.3, .3) : .42, sin(a)*r), vec3(0, a, 0), vec3(size, size*.85, size)));
    }
    return mesh;
})();

const treeGround = (data)=> Float32Array.from(data.x, (x, i)=> groundHeight(x, -data.y[i]) - .1);
function buildTrees(data, maxDistance)
{
    treeTiles ||= new TileSet(treeShader, 3);
    data.ground = treeGround(data);
    // small tiles, so only the nearest few need the detailed tree, in groups of five by five
    const size = 400, wide = 5, groups = new Map;
    for (let i = 0; i < data.x.length; ++i)
    {
        const tx = floor(data.x[i]/size), ty = floor(data.y[i]/size), key = floor(tx/wide) + ',' + floor(ty/wide), small = tx + ',' + ty;
        groups.has(key) || groups.set(key, new Map);
        const tiles = groups.get(key);
        tiles.has(small) ? tiles.get(small).push(i) : tiles.set(small, [i]);
    }
    const tile = (key, list, size)=>
    {
        const [tx, ty] = key.split(',').map(Number);
        return treeTile(data, list, vec3((tx + .5)*size, 60, -(ty + .5)*size), size*.75 + 60, maxDistance);
    };
    for (const [key, small] of groups)
    {
        const tiles = [...small].map(([key, list])=> tile(key, list, size));
        treeTiles.addGroup(tile(key, [...small.values()].flat(), size*wide), tiles, treesNear);
        cityObjects.trees.push(...tiles);
    }
}

const treesNear = 700; // closer than this they are the detailed ones
function treeTile(data, list, center, reach, maxDistance)
{
    const count = list.length, set = new InstancedTile(treeMesh, count, center, reach, maxDistance), m = set.matrixData;
    set.meshNear = treeMeshNear;
    for (let j = 0; j < count; ++j)
    {
        const i = list[j], k = j*16, r = data.size[i], a = i*2.4, c = cos(a)*r, s = sin(a)*r;
        m[k] = c;   m[k+1] = 0;      m[k+2] = -s;
        m[k+4] = 0; m[k+5] = r*.86;  m[k+6] = 0;
        m[k+8] = s; m[k+9] = 0;      m[k+10] = c;
        m[k+12] = data.x[i]; m[k+13] = data.ground[i] + r*.72; m[k+14] = -data.y[i];
    }
    return set;
}

///////////////////////////////////////////////////////////////////////////////
// downtown, floor by floor, cut into blocks so the ones out of view are skipped

function buildDowntown(data)
{
    const count = data.x.length, info = new Float32Array(count*4), corner = new Uint32Array(count);
    const anchor = (v)=> clamp(round((v + 8192)*4), 0, 65535);
    for (let i = 0, k = 0; i < data.run.length; ++i)
        for (let j = data.run[i], c = (anchor(data.x[k/4]) | anchor(-data.y[k/4]) << 16) >>> 0; j--; k += 4)
            corner[k/4] = c, info[k] = data.rnd[i], info[k+1] = data.kind[i], info[k+2] = data.ground[i], info[k+3] = data.top[i];

    // the top of the wall above each point, which on a building's lower wings is not the building's own top;
    // walls end in a parapet a little higher than the roof
    const parapet = 1.1, columns = new Map;
    const column = (v)=> `${info[v*4]},${round(data.x[v]*10)},${round(data.y[v]*10)}`;
    for (let v = 0; v < count; ++v)
        if (info[v*4+1] < 4) { const key = column(v); columns.set(key, max(columns.get(key) ?? -1e9, data.z[v])); }
    const pulls = new Float32Array(count);
    for (let v = 0; v < count; ++v)
    {
        pulls[v] = fract(info[v*4]*131.7 + info[v*4+3]*.317)*.0002;
        if (info[v*4+1] > 0 && info[v*4+1] < 4) info[v*4+3] = min(info[v*4+3], columns.get(column(v)) - parapet);
    }

    // every triangle goes to the block of its first point
    const blockSize = 500, blocks = new Map;
    const add = (a, b, c)=>
    {
        const key = floor(data.x[a]/blockSize) + ',' + floor(data.y[a]/blockSize);
        let block = blocks.get(key);
        block || blocks.set(key, block = []);
        block.push(a, b, c);
        solidTriangle(data.x[a], -data.y[a], data.z[a], data.x[b], -data.y[b], data.z[b], data.x[c], -data.y[c], data.z[c]);
    };
    const {quads: q, tris: t} = data;
    for (let i = 0; i < q.length; i += 4)
        add(q[i], q[i+1], q[i+2]), add(q[i], q[i+2], q[i+3]);
    for (let i = 0; i < t.length; i += 3)
        add(t[i], t[i+1], t[i+2]);

    // tops of buildings lie in the tops of the trim around them, and some parts of buildings in one another, so each
    // building gets a pull of its own, its trim's sides a little more and the trim's tops less; see makeShader
    const pullClass = (a, b, c)=>
    {
        const ux = data.x[b] - data.x[a], uy = data.y[b] - data.y[a], uz = data.z[b] - data.z[a];
        const vx = data.x[c] - data.x[a], vy = data.y[c] - data.y[a], vz = data.z[c] - data.z[a];
        const nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx, flat = abs(nz) > .99*hypot(nx, ny, nz);
        return info[a*4+1] == 4 ? flat ? 2 : 1 : 0;
    };
    const pull = (v, kind)=> pulls[v] + [0, .0001, -.0004][kind];

    const place = new Int32Array(count*3);
    for (const [key, list] of blocks)
    {
        const [bx, by] = key.split(',').map(Number), origin = vec3((bx + .5)*blockSize, 0, -(by + .5)*blockSize);
        place.fill(-1);
        const used = [], indices = new Uint32Array(list.length);
        for (let i = 0; i < list.length; i += 3)
        {
            const kind = pullClass(list[i], list[i+1], list[i+2]);
            for (let j = i; j < i + 3; ++j)
            {
                const v = list[j]*3 + kind;
                indices[j] = place[v] < 0 ? place[v] = used.push(v) - 1 : place[v];
            }
        }
        const floats = new Float32Array(used.length*RENDER3D_VERTEX_FLOATS), ints = new Uint32Array(floats.buffer);
        used.forEach((key, i)=>
        {
            const v = floor(key/3);
            meshWriteVertex(floats, ints, i*RENDER3D_VERTEX_FLOATS, data.x[v] - origin.x, data.z[v], -data.y[v] - origin.z,
                info[v*4+2], info[v*4+3], pull(v, key%3), info[v*4], info[v*4+1], corner[v]);
        });
        const mesh = new Mesh().setVertexData(floats, indices);
        mesh.doubleSided = true; // the walls' outlines run either way round
        addSurface(origin, mesh, downtownShader, 0);
    }
}

///////////////////////////////////////////////////////////////////////////////
// the hand made landmarks

let congressBridge;
const asphalt = new Color(.36, .36, .35, 0).rgbaInt();
// the feet of the landmarks go down into the ground wherever it is lower than they are
function settleLandmarks(data)
{
    for (const part of data.parts)
    {
        if (part.name == 'bridge') continue;
        const points = new Set(data.index.subarray(part.start, part.start + part.count));
        let low = 1e9;
        for (const v of points) low = min(low, data.z[v]);
        for (const v of points)
            if (data.z[v] < low + .3) data.z[v] = min(data.z[v], groundHeight(data.x[v], -data.y[v]) - .5);
    }
}

function buildLandmarks(data)
{
    settleLandmarks(data);
    for (const part of data.parts)
    {
        const origin = vec3(part.x, 0, -part.y), slice = data.index.subarray(part.start, part.start + part.count);
        const low = slice.reduce((a, b)=> min(a, b), 1e9), high = slice.reduce((a, b)=> max(a, b), 0);
        const floats = new Float32Array((high - low + 1)*RENDER3D_VERTEX_FLOATS), ints = new Uint32Array(floats.buffer);
        for (let v = low; v <= high; ++v)
            meshWriteVertex(floats, ints, (v - low)*RENDER3D_VERTEX_FLOATS,
                data.x[v] - origin.x, data.z[v], -data.y[v] - origin.z, data.nx[v], data.nz[v], -data.ny[v],
                data.metal[v] + 2*round(data.glow[v]*50), part.z, part.name == 'bridge' && data.nz[v] > .9 && abs(data.z[v] - 10.3) < .05 ? asphalt :
                    new Color(data.r[v], data.g[v], data.b[v], (data.win[v] + 2*data.tint[v])/255).rgbaInt());
        const mesh = new Mesh().setVertexData(floats, slice.map(v=> v - low));
        mesh.doubleSided = true;
        addSurface(origin, mesh, landmarkShader, 1);
        if (part.name == 'bridge')
            congressBridge = part; // solid in its own way, so it can be flown under
        else for (let i = 0; i < slice.length; i += 3)
        {
            const [a, b, c] = slice.subarray(i, i + 3);
            solidTriangle(data.x[a], -data.y[a], data.z[a], data.x[b], -data.y[b], data.z[b], data.x[c], -data.y[c], data.z[c]);
        }
    }
}

///////////////////////////////////////////////////////////////////////////////
// terrain, water and bridge decks

let groundGrid;
function buildGround(data)
{
    const {gx, gy, height} = data, nx = gx.length, ny = gy.length, block = 56;
    groundGrid = data;
    const at = (i, j)=> height[clamp(j, 0, ny-1)*nx + clamp(i, 0, nx-1)];
    for (let y0 = 0; y0 < ny - 1; y0 += block)
    for (let x0 = 0; x0 < nx - 1; x0 += block)
    {
        const w = min(block, nx - 1 - x0) + 1, h = min(block, ny - 1 - y0) + 1;
        const origin = vec3((gx[x0] + gx[x0+w-1])/2, 0, -(gy[y0] + gy[y0+h-1])/2);
        const floats = new Float32Array(w*h*RENDER3D_VERTEX_FLOATS), ints = new Uint32Array(floats.buffer), indices = [];
        for (let j = 0, k = 0; j < h; ++j)
        for (let i = 0; i < w; ++i, k += RENDER3D_VERTEX_FLOATS)
        {
            const a = x0 + i, b = y0 + j, l = max(a-1, 0), r = min(a+1, nx-1), d = max(b-1, 0), u = min(b+1, ny-1);
            const sx = (at(r, b) - at(l, b))/(gx[r] - gx[l]), sy = (at(a, u) - at(a, d))/(gy[u] - gy[d]);
            const n = hypot(sx, sy, 1);
            meshWriteVertex(floats, ints, k, gx[a] - origin.x, at(a, b), -gy[b] - origin.z, -sx/n, 1/n, sy/n, 0, 0, 0xffffffff);
            if (i < w-1 && j < h-1)
            {
                const v = j*w + i;
                indices.push(v, v+1, v+w+1, v, v+w+1, v+w);
            }
        }
        withPhotos(addSurface(origin, new Mesh().setVertexData(floats, new Uint16Array(indices)), groundShader, 5));
    }

    buildFlat(data.waterX, data.waterY, data.waterZ, data.waterTris, waterShader, 4);
    buildDecks(data);
}

// the simple bridges, whose ends lie on the street; see bridges in tools/export.py
function buildDecks(data)
{
    const {deckX: x, deckY: y, deckZ: z, deckQuads: q} = data, colors = new Uint32Array(x.length);
    for (let i = 0; i < x.length; ++i) // all street where it is off the ground, and what the photo has where it lies on it
        colors[i] = new Color(clamp((z[i & ~3] - groundHeight(x[i], -y[i]) - .2)/.8), 0, 0, 1).rgbaInt();
    const tris = new Uint32Array(q.length*1.5);
    for (let i = 0, k = 0; i < q.length; i += 4, k += 6)
        tris.set([q[i], q[i+1], q[i+2], q[i], q[i+2], q[i+3]], k);
    withPhotos(buildFlat(x, y, z, tris, deckShader, 3, new Float32Array(x.length*2), colors));
}

function withPhotos(o)
{
    o.tileInfo = photoTextures[0];
    o.emissiveMap = photoTextures[1]; o.emissiveMapColor = BLACK;
    o.normalMap = photoTextures[2];
    return o;
}

// the street over the Congress bridge, and on from both ends of its model, which end in the air, until it is on the ground
function buildCongressStreet(b)
{
    const x = [], y = [], z = [], indices = [], texts = [], colors = [], across = [-1, -.5, 0, .5, 1], top = 10.33, half = 145;
    const place = (u, v)=> [b.x + u*cos(b.rot) - v*sin(b.rot), b.y + u*sin(b.rot) + v*cos(b.rot)];
    const ground = (u, v)=> { const [px, py] = place(u, v); return groundHeight(px, -py) + .1; };
    // the north bank rises above the bridge, so there the street is met sooner
    const reach = [-1, 1].map(end=> { let l = 30; while (l < 110 && ground(0, end*(half + l)) < top) l += 2; return l; });
    const rows = [];
    for (let d = reach[0] + 4; d > 0; d -= 4) rows.push([-half - d, d/reach[0]]);
    for (let v = -half; v <= half; v += 5) rows.push([v, 0]);
    for (let d = 4; d < reach[1] + 6; d += 4) rows.push([half + d, d/reach[1]]);
    rows.forEach(([v, k], i)=>
    {
        const first = x.length, wide = k ? 10.55 : 10.2, bridge = 1 - smoothStep(percent(k, .7, 1)), lines = 1 - smoothStep(percent(k, .3, .95));
        const add = (u, h)=>
        {
            const [px, py] = place(u*wide, v);
            x.push(px), y.push(py), z.push(h), texts.push(u*wide, v), colors.push(new Color(bridge, lines, 0, 1).rgbaInt());
        };
        for (const u of across)
        {
            const g = ground(u*wide, v);
            add(u, k > 1 ? g - .15 : k ? max(lerp(top, g, smoothStep(k)), g) : top);
        }
        for (const u of [-1, 1]) add(u, k ? ground(u*wide, v) - 3 : top - .3); // the foot of the walls at the sides
        if (i) for (const [a, c] of [[0, 1], [1, 2], [2, 3], [3, 4], [5, 0], [4, 6]])
            indices.push(first+a-7, first+c-7, first+c, first+a-7, first+c, first+a);
    });
    withPhotos(buildFlat(x, y, z, new Uint32Array(indices), deckShader, 3, texts, colors));
}

// one mesh from places and triangles, seen from both sides
function buildFlat(x, y, z, indices, shader, order, texts, colors)
{
    const floats = new Float32Array(x.length*RENDER3D_VERTEX_FLOATS), ints = new Uint32Array(floats.buffer);
    for (let i = 0; i < x.length; ++i)
        meshWriteVertex(floats, ints, i*RENDER3D_VERTEX_FLOATS, x[i], z[i], -y[i], 0, 1, 0,
            texts ? texts[i*2] : 0, texts ? texts[i*2+1] : 0, colors ? colors[i] : 0xffffffff);
    const mesh = new Mesh().setVertexData(floats, indices);
    mesh.doubleSided = true;
    return addSurface(vec3(), mesh, shader, order);
}

// a ball around the camera, drawn last where nothing else is
function buildSkyBall()
{
    const mesh = buildSphere(2, 32, 16, true);
    mesh.doubleSided = true;
    const o = addSurface(vec3(), mesh, skyShader, 9);
    o.castShadow = false;
    return o;
}

///////////////////////////////////////////////////////////////////////////////
// what is solid: the height of the roofs in 4 meter cells around downtown, and the ground everywhere

const solidCell = 4, solidCount = 2200, solidX = -300 - solidCell*solidCount/2, solidZ = 750 - solidCell*solidCount/2;
const solidGrid = new Float32Array(solidCount*solidCount).fill(-1e3);

function solidMark(x, z, y)
{
    const i = floor((x - solidX)/solidCell), j = floor((z - solidZ)/solidCell);
    if (i >= 0 && j >= 0 && i < solidCount && j < solidCount)
        solidGrid[j*solidCount + i] = max(solidGrid[j*solidCount + i], y);
}

function solidBox(x, z, hw, hh, c, s, y)
{
    if (abs(x - solidX - solidCell*solidCount/2) > solidCell*solidCount/2 + 100) return;
    const nu = ceil(hw*2/3), nv = ceil(hh*2/3);
    for (let i = 0; i <= nu; ++i)
    for (let j = 0; j <= nv; ++j)
    {
        const u = (i/nu*2 - 1)*hw, v = (j/nv*2 - 1)*hh;
        solidMark(x + u*c - v*s, z + u*s + v*c, y);
    }
}

function solidTriangle(ax, az, ay, bx, bz, by, cx, cz, cy)
{
    const n = ceil(max(hypot(bx-ax, bz-az), hypot(cx-ax, cz-az), hypot(cx-bx, cz-bz))/3) || 1;
    for (let i = 0; i <= n; ++i)
    for (let j = 0; j <= n - i; ++j)
    {
        const u = i/n, v = j/n, w = 1 - u - v;
        solidMark(ax*w + bx*u + cx*v, az*w + bz*u + cz*v, ay*w + by*u + cy*v);
    }
}

function roofHeight(x, z)
{
    const i = floor((x - solidX)/solidCell), j = floor((z - solidZ)/solidCell);
    return i >= 0 && j >= 0 && i < solidCount && j < solidCount ? solidGrid[j*solidCount + i] : -1e3;
}

// the ground's height, never below the lake; asked for millions of times while loading, so which line of the grid is
// before a place comes from a table
let groundLines;
function groundHeight(x, z)
{
    const {gx, gy, height} = groundGrid, nx = gx.length, step = 10;
    groundLines ||= [gx, gy].map(g=>
    {
        const table = new Uint16Array(ceil((g.at(-1) - g[0])/step) + 1);
        for (let i = 0, a = 0; i < table.length; ++i)
        {
            while (a < g.length - 2 && g[a+1] <= g[0] + i*step) ++a;
            table[i] = a;
        }
        return table;
    });
    const line = (g, table, v)=>
    {
        let a = table[clamp(floor((v - g[0])/step), 0, table.length - 1)];
        while (a < g.length - 2 && g[a+1] <= v) ++a;
        return a;
    };
    const i = line(gx, groundLines[0], x), j = line(gy, groundLines[1], -z), k = j*nx + i;
    const u = clamp((x - gx[i])/(gx[i+1] - gx[i])), v = clamp((-z - gy[j])/(gy[j+1] - gy[j]));
    return max(0, lerp(lerp(height[k], height[k+1], u), lerp(height[k+nx], height[k+nx+1], u), v));
}
