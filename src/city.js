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
        this.tiles = [];
    }

    render3D() { for (const tile of this.tiles) tile.render3D(); }
}

const smallestAngle = .0012; // about one pixel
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
        const c = this.center;
        this.drawn = this.maxDistance + this.reach > c.distance(render3D.camera.pos) &&
            render3DSphereVisible(c.x, c.y, c.z, this.reach);
        if (!this.drawn) return;
        if (this.sizes)
        {
            // biggest first, down to the ones too small to see, whose roofs are in the photo on the ground anyway
            const smallest = max(0, c.distance(render3D.camera.pos) - this.reach)*smallestAngle;
            let a = 0, b = this.maxCount;
            while (a < b) { const mid = a + b >> 1; this.sizes[mid] > smallest ? a = mid + 1 : b = mid; }
            this.count = a;
            if (!a) return this.drawn = false;
        }
        if (this.meshNear) this.mesh = c.distance(render3D.camera.pos) < 700 ? this.meshNear : treeMesh;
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
function buildBuildings(data, maxDistance=1e9)
{
    buildingTiles ||= new TileSet(buildingShader, 2);
    let i = 0;
    for (const [tx, ty, count] of data.tiles)
    {
        const size = data.tile, center = vec3((tx + .5)*size, 60, -(ty + .5)*size);
        const set = new InstancedTile(buildingMesh, count, center, size*.75, maxDistance);
        const m = set.matrixData, info = set.dataValues = new Float32Array(count*4);
        const size1 = (n)=> max(data.height[n], min(data.hw[n], data.hh[n])*2);
        const order = Array.from({length: count}, (_, j)=> i + j).sort((a, b)=> size1(b) - size1(a));
        set.sizes = Float32Array.from(order, size1);
        const first = i;
        for (let j = 0; j < count; ++j)
        {
            i = order[j];
            const k = j*16, a = data.angle[i], c = cos(a), s = sin(a), hw = data.hw[i], hh = data.hh[i];
            m[k] = c*hw;  m[k+1] = 0; m[k+2] = -s*hw; m[k+3] = 0;
            m[k+4] = 0;   m[k+5] = 1; m[k+6] = 0;     m[k+7] = 0;
            m[k+8] = s*hh; m[k+9] = 0; m[k+10] = c*hh; m[k+11] = 0;
            m[k+12] = data.x[i]; m[k+13] = 0; m[k+14] = -data.y[i]; m[k+15] = 1;
            const top = data.ground[i] + data.height[i];
            info[j*4] = fract(data.x[i]*.7131 + data.y[i]*.3917); // a random number of its own, from its place
            info[j*4+1] = data.kind[i];
            info[j*4+2] = data.ground[i];
            info[j*4+3] = top;
            solidBox(data.x[i], -data.y[i], hw, hh, c, -s, top);
        }
        i = first + count;
        set.markDataDirty(0, count);
        cityObjects.buildings.push(set);
        buildingTiles.tiles.push(set);
    }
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

function buildTrees(data, maxDistance)
{
    treeTiles ||= new TileSet(treeShader, 3);
    // sorted into smaller tiles than the file's, so only the nearest few need the detailed tree
    const size = 400, tiles = new Map;
    for (let i = 0; i < data.x.length; ++i)
    {
        const key = floor(data.x[i]/size) + ',' + floor(data.y[i]/size);
        tiles.has(key) ? tiles.get(key).push(i) : tiles.set(key, [i]);
    }
    for (const [key, list] of tiles)
    {
        const [tx, ty] = key.split(',').map(Number), count = list.length;
        const center = vec3((tx + .5)*size, 60, -(ty + .5)*size);
        const set = new InstancedTile(treeMesh, count, center, size*.9, maxDistance);
        set.meshNear = treeMeshNear;
        const m = set.matrixData;
        for (let j = 0; j < count; ++j)
        {
            const i = list[j], k = j*16, r = data.size[i], a = i*2.4, c = cos(a)*r, s = sin(a)*r;
            m[k] = c;   m[k+1] = 0;      m[k+2] = -s;
            m[k+4] = 0; m[k+5] = r*.86;  m[k+6] = 0;
            m[k+8] = s; m[k+9] = 0;      m[k+10] = c;
            m[k+12] = data.x[i]; m[k+13] = data.ground[i] + r*.72; m[k+14] = -data.y[i];
        }
        cityObjects.trees.push(set);
        treeTiles.tiles.push(set);
    }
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

    const place = new Int32Array(count);
    for (const [key, list] of blocks)
    {
        const [bx, by] = key.split(',').map(Number), origin = vec3((bx + .5)*blockSize, 0, -(by + .5)*blockSize);
        place.fill(-1);
        const used = [], indices = new Uint32Array(list.length);
        list.forEach((v, i)=> indices[i] = place[v] < 0 ? place[v] = used.push(v) - 1 : place[v]);
        const floats = new Float32Array(used.length*RENDER3D_VERTEX_FLOATS), ints = new Uint32Array(floats.buffer);
        used.forEach((v, i)=> meshWriteVertex(floats, ints, i*RENDER3D_VERTEX_FLOATS,
            data.x[v] - origin.x, data.z[v], -data.y[v] - origin.z,
            info[v*4+2], info[v*4+3], 0, info[v*4], info[v*4+1], corner[v]));
        const mesh = new Mesh().setVertexData(floats, indices);
        mesh.doubleSided = true; // the walls' outlines run either way round
        addSurface(origin, mesh, downtownShader, 0);
    }
}

///////////////////////////////////////////////////////////////////////////////
// the hand made landmarks

let congressBridge;
const asphalt = new Color(.36, .36, .35, 0).rgbaInt();
function buildLandmarks(data)
{
    for (const part of data.parts)
    {
        const origin = vec3(part.x, 0, -part.y), slice = data.index.subarray(part.start, part.start + part.count);
        const low = slice.reduce((a, b)=> min(a, b), 1e9), high = slice.reduce((a, b)=> max(a, b), 0);
        const floats = new Float32Array((high - low + 1)*RENDER3D_VERTEX_FLOATS), ints = new Uint32Array(floats.buffer);
        for (let v = low; v <= high; ++v)
            meshWriteVertex(floats, ints, (v - low)*RENDER3D_VERTEX_FLOATS,
                data.x[v] - origin.x, data.z[v], -data.y[v] - origin.z, data.nx[v], data.nz[v], -data.ny[v],
                data.metal[v], part.z, part.name == 'bridge' && data.nz[v] > .9 && abs(data.z[v] - 10.3) < .05 ? asphalt :
                    new Color(data.r[v], data.g[v], data.b[v], data.win[v]).rgbaInt());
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
        const o = addSurface(origin, new Mesh().setVertexData(floats, new Uint16Array(indices)), groundShader, 5, photoTextures[0]);
        o.emissiveMap = photoTextures[1]; o.emissiveMapColor = BLACK;
        o.normalMap = photoTextures[2];
    }

    buildFlat(data.waterX, data.waterY, data.waterZ, data.waterTris, waterShader, 4);
    const q = data.deckQuads, tris = new Uint32Array(q.length*1.5);
    for (let i = 0, k = 0; i < q.length; i += 4, k += 6)
        tris.set([q[i], q[i+1], q[i+2], q[i], q[i+2], q[i+3]], k);
    buildFlat(data.deckX, data.deckY, data.deckZ, tris, deckShader, 3);
}

// the Congress bridge's model ends in the air, so a ramp carries the street from each end down to the ground
function buildRamps(b)
{
    const x = [], y = [], z = [], indices = [], steps = 12, long = 110, wide = 10.5;
    for (const end of [-1, 1])
    for (let i = 0; i <= steps; ++i)
    {
        const v = end*(144 + i/steps*long), low = [], first = x.length;
        for (const u of [-wide, wide])
        {
            const px = b.x + u*cos(b.rot) - v*sin(b.rot), py = b.y + u*sin(b.rot) + v*cos(b.rot), g = groundHeight(px, -py);
            x.push(px, px), y.push(py, py), z.push(0, g - 3), low.push(g);
        }
        z[first] = z[first+2] = lerp(10.3, max(...low) + .15, smoothStep(i/steps));
        if (i) for (const [a, c] of [[0, 2], [0, 1], [2, 3]])
            indices.push(first+a-4, first+c-4, first+c, first+a-4, first+c, first+a);
    }
    buildFlat(x, y, z, new Uint32Array(indices), deckShader, 3);
}

// one mesh from places and triangles, seen from both sides
function buildFlat(x, y, z, indices, shader, order)
{
    const floats = new Float32Array(x.length*RENDER3D_VERTEX_FLOATS), ints = new Uint32Array(floats.buffer);
    for (let i = 0; i < x.length; ++i)
        meshWriteVertex(floats, ints, i*RENDER3D_VERTEX_FLOATS, x[i], z[i], -y[i], 0, 1, 0, 0, 0, 0xffffffff);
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

// the ground's height, never below the lake
function groundHeight(x, z)
{
    const {gx, gy, height} = groundGrid, nx = gx.length;
    const find = (g, v)=>
    {
        let a = 0, b = g.length - 1;
        while (b - a > 1) { const m = a + b >> 1; g[m] > v ? b = m : a = m; }
        return [a, clamp((v - g[a])/(g[b] - g[a]))];
    };
    const [i, u] = find(gx, x), [j, v] = find(gy, -z), k = j*nx + i;
    return max(0, lerp(lerp(height[k], height[k+1], u), lerp(height[k+nx], height[k+nx+1], u), v));
}
