"""austin_film render data -> the compact files in data/ that the page loads. Only reads from the film project.

Run with a Python that has numpy and Pillow:
    python tools/export.py path/to/austin_film [part ...]      parts: buildings core landmarks ground trees photos

Every .bin is gzip over: u32 header length, a JSON header, then the arrays one after another.
Each array is stored as byte planes, all low bytes first, which gzip packs much better; "delta" arrays hold differences.
Positions are metres from the State Capitol: x east, y north, z up from Lady Bird Lake. The page turns them to its own axes.
"""
import gzip, json, math, sys
from pathlib import Path
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True      # nothing may be written next to the film's modules
Image.MAX_IMAGE_PIXELS = None
FILM = Path(sys.argv[1]).resolve()
RD, OUT = FILM / "render_data", Path(__file__).resolve().parent.parent / "data"
OUT.mkdir(exist_ok=True)
TILE = 2000                          # metres
RINGS = (4000, 9000, 18000, 1e9)     # one file per ring of tiles, nearest first


def save(name, arrays, **extra):
    """arrays: name -> (numpy array, scale to real units, delta coded or not)"""
    head, blobs = dict(extra, arrays={}), []
    offset = 0
    for k, (a, scale, delta) in arrays.items():
        a = np.ascontiguousarray(a).ravel()
        if delta:
            a = np.diff(a.astype(np.int32), prepend=0)
            a = a.astype(np.int16) if len(a) and np.abs(a).max() < 32768 else a.astype(np.int32)
        kind = {"u": "Uint", "i": "Int"}[a.dtype.kind] + str(a.itemsize * 8)
        raw = a.astype(a.dtype.newbyteorder("<")).view(np.uint8).reshape(-1, a.itemsize).T.tobytes()
        head["arrays"][k] = dict(type=kind, count=len(a), offset=offset, scale=scale, delta=int(delta))
        blobs.append(raw); offset += len(raw)
    h = json.dumps(head, separators=(",", ":")).encode()
    data = gzip.compress(len(h).to_bytes(4, "little") + h + b"".join(blobs), 9, mtime=0)
    (OUT / name).write_bytes(data)
    print(f"{name:20} {len(data) / 1024:8.0f} KB", flush=True)


q = lambda a, step, t: np.round(np.asarray(a, float) / step).astype(t)


def ring_of(tx, ty):
    d = np.hypot((tx + .5) * TILE + 300, (ty + .5) * TILE + 750)
    return np.searchsorted(RINGS, d, side="right")


def tiled(x, y):
    """Sort order by ring and tile, and the tile of each item."""
    tx, ty = np.floor(x / TILE).astype(int), np.floor(y / TILE).astype(int)
    r = ring_of(tx, ty)
    return np.lexsort((x, np.floor(y / 250), tx, ty, r)), tx, ty, r


def buildings():
    """The film's far city back to one rotated box per building: 8 points each, or 10 for a house with its ridge."""
    F = np.load(RD / "city_far.npz")
    rows = []
    for k in range(int(F["n"])):
        V, kind = F[f"V{k}"].astype(float) * 100, F[f"kind{k}"]
        house = kind < .5
        # walk the chunk: houses take 10 points, all others 8
        first, i, n = [], 0, len(V)
        hs = house.tolist()
        while i < n:
            first.append(i); i += 10 if hs[i] else 8
        f = np.array(first)
        a, b, d = V[f, :2], V[f + 1, :2], V[f + 3, :2]
        c = (V[f + 2, :2] + a) / 2
        gz, top = F[f"gz{k}"][f] * 100, F[f"top{k}"][f] * 100
        rows.append(np.c_[c, np.hypot(*(b - a).T) / 2, np.hypot(*(d - a).T) / 2, np.arctan2(b[:, 1] - a[:, 1], b[:, 0] - a[:, 0]), gz, top - gz, kind[f]])
    B = np.concatenate(rows)
    order, tx, ty, r = tiled(B[:, 0], B[:, 1])
    print("simple buildings", len(B), "per ring", np.bincount(r))
    for ring in range(len(RINGS)):
        o = order[r[order] == ring]
        b, t = B[o], np.c_[tx[o], ty[o]]
        start = np.flatnonzero(np.r_[True, np.any(np.diff(t, axis=0) != 0, axis=1)])
        tiles = [[int(t[s, 0]), int(t[s, 1]), int(e - s)] for s, e in zip(start, np.r_[start[1:], len(o)])]
        save(f"buildings{ring}.bin", dict(
            x=(q(b[:, 0], .25, np.int32), .25, True), y=(q(b[:, 1], .25, np.int32), .25, True),
            hw=(q(b[:, 2], .1, np.uint16), .1, False), hh=(q(b[:, 3], .1, np.uint16), .1, False),
            angle=(np.round((b[:, 4] % math.pi) / math.pi * 1024).astype(np.uint16) % 1024, math.pi / 1024, False),
            ground=(q(b[:, 5], .1, np.int16), .1, False), height=(q(b[:, 6], .1, np.uint16), .1, False),
            kind=(b[:, 7].astype(np.uint8), 1, False)), tile=TILE, tiles=tiles)


def core():
    """Downtown, floor by floor: the film's own mesh, with what the shader needs once per run of points."""
    C = np.load(RD / "city_core.npz")
    V = q(C["V"] * 100.0, .025, np.int32)
    A = np.c_[q(C["rnd"], 1 / 65535, np.int64), C["kind"].astype(int), q(C["gz"] * 100.0, .1, np.int64), q(C["top"] * 100.0, .1, np.int64)]
    s = np.flatnonzero(np.r_[True, np.any(np.diff(A, axis=0) != 0, axis=1)])
    A = A[s]
    save("downtown.bin", dict(
        x=(V[:, 0], .025, True), y=(V[:, 1], .025, True), z=(V[:, 2], .025, True),
        quads=(C["Q"], 1, True), tris=(C["T"], 1, True),
        run=(np.diff(np.r_[s, len(V)]).astype(np.uint32), 1, False),
        rnd=(A[:, 0].astype(np.uint16), 1 / 65535, False), kind=(A[:, 1].astype(np.uint8), 1, False),
        ground=(A[:, 2].astype(np.int16), .1, False), top=(A[:, 3].astype(np.int16), .1, False)))


def split_normals(V, faces, sharp=math.cos(math.radians(32))):
    """Triangles with their own points, smooth across faces that meet at a shallow angle."""
    T = np.concatenate([np.concatenate([f[:, [0, i, i + 1]] for i in range(1, f.shape[1] - 1)]) for f, _ in faces])
    P = V[T].astype(float)
    n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); area = np.linalg.norm(n, axis=1)
    keep = area > 1e-6
    T, P, n = T[keep], P[keep], n[keep]
    unit = n / np.linalg.norm(n, axis=1)[:, None]
    _, place = np.unique(np.round(P.reshape(-1, 3), 3), axis=0, return_inverse=True)
    place = place.ravel(); corner_face = np.repeat(np.arange(len(T)), 3)
    order = np.argsort(place, kind="stable"); cut = np.flatnonzero(np.diff(place[order])) + 1
    N = np.zeros((len(place), 3))
    for g in np.split(order, cut):
        f = corner_face[g]; near = unit[f] @ unit[f].T > sharp
        N[g] = near @ n[f]
    N /= np.linalg.norm(N, axis=1)[:, None]
    return P.reshape(-1, 3), N


def landmarks():
    sys.path[:0] = [str(FILM / "kit"), str(RD)]
    import landmarks as LM
    sites = json.loads((RD / "sites.json").read_text())
    P, N, C, M, parts, total = [], [], [], [], [], 0
    for key, st in sites.items():
        c, s = math.cos(st["rot"]), math.sin(st["rot"]); R = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]); n0 = total
        for part in LM.LANDMARKS[key]():
            v, n = split_normals(part["p"]["V"], part["p"]["faces"])
            P.append(v @ R.T + (st["x"], st["y"], st["z"])); N.append(n @ R.T)
            C.append(np.tile([*np.sqrt(np.clip(part["col"], 0, 1)), 1.0 if part["win"] else 0.0], (len(v), 1)))
            M.append(np.full(len(v), part["metal"])); total += len(v)
        parts.append(dict(name=key, start=n0, count=total - n0, **{k: round(st[k], 4) for k in ("x", "y", "z", "rot")}))
    P, N, C, M = map(np.concatenate, (P, N, C, M))
    row = np.c_[q(P, .02, np.int64), q(N, 1 / 127, np.int64), q(C, 1 / 255, np.int64), q(M, 1 / 255, np.int64)]
    # weld what is the same in every number, keeping the order and the landmarks apart
    who = np.repeat(np.arange(len(parts)), [p["count"] for p in parts])
    _, first, inv = np.unique(np.c_[who, row], axis=0, return_index=True, return_inverse=True)
    rank = np.argsort(np.argsort(first)); row = row[np.sort(first)]; index = rank[inv.ravel()]
    save("landmarks.bin", dict(
        x=(row[:, 0], .02, True), y=(row[:, 1], .02, True), z=(row[:, 2], .02, True),
        **{k: (row[:, 3 + i].astype(np.int8), 1 / 127, False) for i, k in enumerate(("nx", "ny", "nz"))},
        **{k: (row[:, 6 + i].astype(np.uint8), 1 / 255, False) for i, k in enumerate(("r", "g", "b", "win"))},
        metal=(row[:, 10].astype(np.uint8), 1 / 255, False), index=(index, 1, True)), parts=parts)
    print("landmarks", len(row), "points", len(index) // 3, "triangles")


def ground():
    G = np.load(RD / "ground.npz"); lake = float(G["lake"])
    gx, gy, Z = G["gx"], G["gy"], G["z"] - lake

    def pick(g):                       # every line near the centre, every other one further out
        i = np.arange(len(g)); keep = (np.abs(g + 300) < 3000) | (i % 2 == 0)
        keep[[0, -1]] = True
        return np.flatnonzero(keep)
    ix, iy = pick(gx), pick(gy)
    z = q(Z[np.ix_(iy, ix)], .1, np.int32)
    wv, wt = G["water_v"], G["water_t"].astype(np.int64)
    # the other bridges as plain decks; what the map has at the Congress bridge is part of its own model
    bv, bf = G["bridge_v"].copy(), G["bridge_f"]; bv[:, 2] -= lake
    a, b = G["bridge"]; L = np.hypot(*(b - a)); d = (b - a) / L; r = bv[:, :2] - a
    inside = (np.abs(r @ (-d[1], d[0])) < 15) & (r @ d > -14) & (r @ d < L + 14)
    bf = bf[~inside[bf].any(1)]
    used, bf = np.unique(bf, return_inverse=True); bv = bv[used]; bf = bf.reshape(-1, 4)
    print("terrain", z.shape, "water", len(wv), "decks", len(bv), "Congress bridge length", round(L, 1))
    save("ground.bin", dict(
        gx=(q(gx[ix], .5, np.int32), .5, True), gy=(q(gy[iy], .5, np.int32), .5, True), height=(z, .1, True),
        waterX=(q(wv[:, 0], .25, np.int32), .25, True), waterY=(q(wv[:, 1], .25, np.int32), .25, True), waterZ=(q(wv[:, 2] - lake, .1, np.int32), .1, True), waterTris=(wt, 1, True),
        deckX=(q(bv[:, 0], .1, np.int32), .1, True), deckY=(q(bv[:, 1], .1, np.int32), .1, True), deckZ=(q(bv[:, 2], .1, np.int32), .1, True), deckQuads=(bf, 1, True)))


def trees():
    T = np.load(RD / "trees.npz"); P = np.concatenate([T["near"], T["far"]])
    order, tx, ty, r = tiled(P[:, 0], P[:, 1])
    for ring in range(3):
        o = order[r[order] == ring]
        if not len(o):
            continue
        p, t = P[o], np.c_[tx[o], ty[o]]
        start = np.flatnonzero(np.r_[True, np.any(np.diff(t, axis=0) != 0, axis=1)])
        tiles = [[int(t[s, 0]), int(t[s, 1]), int(e - s)] for s, e in zip(start, np.r_[start[1:], len(o)])]
        save(f"trees{ring}.bin", dict(x=(q(p[:, 0], .5, np.int32), .5, True), y=(q(p[:, 1], .5, np.int32), .5, True), ground=(q(p[:, 2], .2, np.int32), .2, True),
                                      size=(q(p[:, 3], .1, np.uint8), .1, False)), tile=TILE, tiles=tiles)
        print("  trees", len(o))


def photos(only="cba"):
    for k, px, quality in filter(lambda q: q[0] in only, (("c", 4096, 62), ("b", 4096, 60), ("a", 2048, 62))):
        im = Image.open(RD / f"photog_{k}.jpg").convert("RGB")
        if im.size[0] != px:
            im = im.resize((px, px), Image.LANCZOS)
        if k == "c":                   # its alpha holds the streets, kept above half so no color is lost under it
            road = Image.open(RD / "ground_c.png").getchannel("R").resize((px, px), Image.BOX)
            im.putalpha(road.point(lambda v: 255 - v // 2))
        im.save(OUT / f"photo_{k}.webp", quality=quality, alpha_quality=60, method=4)
        print(f"photo_{k}.webp {(OUT / f'photo_{k}.webp').stat().st_size / 1024:12.0f} KB", flush=True)


if __name__ == "__main__":
    for part in sys.argv[2:] or ("buildings", "core", "landmarks", "ground", "trees", "photos"):
        name, _, only = part.partition(":"); globals()[name](*filter(None, [only]))      # photos:c makes one photo
    print("total", round(sum(f.stat().st_size for f in OUT.iterdir()) / 1e6, 2), "MB")
