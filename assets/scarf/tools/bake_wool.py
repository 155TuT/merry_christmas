"""Generate the scarf material from its stitch chart. No reference images required.

UV convention: row 0 is at v=0. Rows increase with v. All arrays below keep
that convention until PNG serialization. +X and +Y are the UV tangent axes,
including on the back. The model supplies the per-face tangent handedness.
"""

from argparse import ArgumentParser
from pathlib import Path
import json
import math
import time

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom
from scipy.spatial import cKDTree


ROOT = Path(__file__).resolve().parents[1]
COLS, ROWS, TILE = 45, 896, 64
W, H = 4.0, 3.125                     # physical stitch size, millimetres
SX, SY = 72, 54                      # samples per stitch before filtering
TW, TH = COLS * SX, TILE * SY
MX, MY = 256, 200                    # lookup samples per physical stitch
SEED = 122524
F = np.float32


def load_chart(path):
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    rows, palette = data["rows"], data["colors"]
    if (data["width"], data["height"]) != (COLS, ROWS) or len(rows) != ROWS:
        raise ValueError("Expected a 45 by 896 stitch chart")
    if any(len(row) != COLS or not row.isascii() for row in rows):
        raise ValueError("The chart must contain one ASCII character per stitch")
    if not set("".join(rows)) <= set(palette):
        raise ValueError("The chart uses an unlisted yarn")
    yarns = np.zeros((128, 3), F)
    for symbol, color in palette.items():
        if not color.startswith("#") or len(color) != 7:
            raise ValueError(f"Bad yarn colour for {symbol}")
        yarns[ord(symbol)] = list(bytes.fromhex(color[1:]))
    ids = np.frombuffer("".join(rows).encode("ascii"), np.uint8).reshape(ROWS, COLS)
    v = yarns[ids] / 255
    return np.where(v < .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4)


def wire(view):
    """Project a continuous thread swept along a periodic stockinette loop.

    The source path runs from one sinker arc to the next. Spheres along
    the path compete for visibility on both sides of the fabric. Keep the
    winning yarn's chart address as well as its height and local coordinates.
    """
    t = np.linspace(-np.pi, np.pi, 1537)
    x = W * t / (2 * np.pi) + 1.075 * np.sin(2*t) + .01 * np.sin(4*t)
    y = 2.46 * np.cos(t)
    z = -.81 * (np.cos(2*t) + .24*np.cos(t) - .12*np.cos(4*t)) * view
    length = np.r_[0., np.cumsum(np.sqrt(np.diff(x)**2 + np.diff(y)**2 + np.diff(z)**2))]
    dx, dy = np.gradient(x), np.gradient(y)
    radius = 1.035
    px = ((np.arange(3 * MX) + .5) / MX - 1.5) * W
    py = ((np.arange(3 * MY) + .5) / MY - 1.5) * H
    height = np.full((3 * MY, 3 * MX), -10.)
    nearest = np.zeros(height.shape, dtype=np.int32)
    for k, (cx, cy, cz) in enumerate(zip(x, y, z)):
        u = slice(*np.searchsorted(px, [cx-radius, cx+radius]))
        v = slice(*np.searchsorted(py, [cy-radius, cy+radius]))
        r2 = radius**2 - (px[u]-cx)**2 - (py[v, None]-cy)**2
        depth = np.where(r2 >= 0, np.sqrt(np.maximum(r2, 0)) + cz, -10)
        mask = depth > height[v, u]
        nearest[v, u][mask] = k
        np.maximum(height[v, u], depth, out=height[v, u])

    # Fold all nine neighbouring stitch projections onto a periodic cell.
    tiles = height.reshape(3, MY, 3, MX).transpose(0, 2, 1, 3)
    choice = np.argmax(tiles.reshape(9, MY, MX), axis=0)
    j, i = np.mgrid[:MY, :MX]
    ix, iy = (choice % 3) * MX + i, (choice // 3) * MY + j
    k = nearest[iy, ix]
    along = length[k]
    across = ((px[ix]-x[k]) * dy[k] - (py[iy]-y[k]) * dx[k])
    angle = view * np.arcsin(np.clip(across / (radius*np.hypot(dx[k], dy[k])), -1, 1))
    assert height[iy, ix].min() > -1, "Open gap in the knit projection"
    return (np.maximum(height[iy, ix], .46).astype(F), (1-choice % 3).astype(np.int16),
            (1-choice // 3).astype(np.int16), along.astype(F), angle.astype(F), F(length[-1]), np.arctan2(dy[k], dx[k]).astype(F))


def lattice(rng, nx, ny, blur=3):
    """A smooth, periodic random field with a fixed physical wavelength."""
    noise = rng.standard_normal((ny, nx), dtype=F)
    return zoom(noise, (TH/ny, TW/nx), order=blur, grid_mode=True, mode="grid-wrap")


def coordinates(rng):
    # Wale drift, local tension, and slight unevenness of hand knitting.
    def axis(horizontal):
        a = (.042 * lattice(rng, 16, 10) + .052 * lattice(rng, 45, 64)
             + .018 * lattice(rng, 92, 96) + .007 * lattice(rng, 225, 220, 1))
        if horizontal:
            a += (np.arange(TW, dtype=F) + .5) / SX
            a *= MX
            n = MX
        else:
            a += (np.arange(TH, dtype=F)[:, None] + .5) / SY
            a *= MY
            n = MY
        return np.divmod(np.floor(a).astype(np.int16), n)
    return axis(True), axis(False)


def stray_fibres(rng, angle, u, v, view):
    """Rasterise relaxed, partly detached fibres with periodic V support."""
    n = COLS * TILE * 24
    # Each thin fibre follows its local yarn with a small change of heading.
    x = rng.uniform(0, TW, n).astype(F)
    y = rng.uniform(0, TH, n).astype(F)
    i, j = x.astype(int), y.astype(int)
    direction = angle[v[j, i], u[j, i]] + view*.53 + .49*rng.standard_normal(n, dtype=F)
    dx, dy = np.cos(direction)[:, None], np.sin(direction)[:, None]
    length = np.clip(rng.lognormal(.22, .57, n), .45, 3.8).astype(F)[:, None]
    bend = .14*rng.standard_normal((n, 1), dtype=F)
    t = np.linspace(0, 1, 42, dtype=F)
    side = length * bend * np.sin(np.pi*t)
    px = (x[:, None] + (length*t*dx - side*dy) * (SX/W)).ravel()
    py = (y[:, None] + (length*t*dy + side*dx) * (SY/H)).ravel()
    i, j = np.floor(px).astype(np.int32), np.floor(py).astype(np.int32)
    fx, fy = px - i.astype(F), py - j.astype(F)
    weight = (np.maximum(np.sin(np.pi*t), 0)**.42 * length * SX/(W*len(t))).ravel()
    result = np.zeros(TW*TH, dtype=F)
    for cx, ax in [(i, 1-fx), (i+1, fx)]:
        for cy, ay in [(j, 1-fy), (j+1, fy)]:
            ind = (cx % TW) + (cy % TH) * TW
            result += np.bincount(ind, ax*ay*weight, minlength=TW*TH)
    return 1-np.exp(-1.6*result.reshape(TH, TW))


def fibres(view, coords):
    """Apply a three-ply twist, secondary filaments and stray wool to the loop."""
    rng = np.random.default_rng(SEED + view)
    (i, u), (j, v) = coords
    height, di, dj, arc, theta, length, angle = wire(view)
    x = np.clip(i + di[v, u], 0, COLS-1)
    y = j + dj[v, u]
    z = height[v, u]
    # The same spinning phase follows a course over each sinker arc.
    s = arc[v, u] + x * length
    a = theta[v, u]
    offset = np.random.default_rng(SEED).uniform(0, 2*np.pi, TILE).astype(F)[y % TILE]
    twist = 3*a + 2.89*s + offset + .45*lattice(rng, 58, 75)
    grooves = np.maximum(0, -np.cos(twist))**4
    plies = .060*np.cos(twist) - .058*grooves
    filament = (np.sin(4.31*twist + .42*s + .8*lattice(rng, 90, 98))
                + np.sin(6.73*twist - .95*s + 1.6*lattice(rng, 116, 127))) * .5
    nap = rng.standard_normal(z.shape, dtype=F)
    fluff = lattice(rng, 640, 715, 1)
    fuzz = stray_fibres(rng, angle, u, v, view)
    h = .72*z + plies + .031*filament + .019*fluff + .017*nap + .158*fuzz
    reflectance = (1 + .079*filament + .055*fluff + .060*nap + .348*(fuzz-fuzz.mean())
                   - .09*(grooves-.1875) + .023*lattice(rng, 107, 180))
    return x, y, h, reflectance


def box(data, factor):
    """Average in linear light with identical texel centres for all channels."""
    return data.reshape(TH//factor, factor, TW//factor, factor).mean((1, 3))


def horizons(h):
    """Diffuse visibility from the horizon slopes in eight azimuths."""
    obscured = np.zeros(h.shape, F)
    for i, j in [(0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1)]:
        peak = np.zeros(h.shape, F)
        for dist in (1, 2, 4, 7, 11, 18, 25):
            a, b = i * dist, j * dist
            step = math.hypot(a * (2*W/SX), b * (2*H/SY))
            neighbour = np.roll(h, (b, a), axis=(0, 1))
            # V repeats. U terminates at the two selvedges.
            if a > 0:
                neighbour[:, :a] = h[:, :1]
            if a < 0:
                neighbour[:, a:] = h[:, -1:]
            np.maximum(peak, (neighbour - h) / step, out=peak)
        obscured += peak**2 / (1+peak**2)
    return np.clip(1. - .93 * obscured / 8, 0., 1.)


def surface(h, reflectance):
    h = gaussian_filter(h, .55, mode=("wrap", "nearest"))
    nx = box((np.roll(h, 1, 1) - np.roll(h, -1, 1)) / (2*W/SX), 2)
    ny = box((np.roll(h, 1, 0) - np.roll(h, -1, 0)) / (2*H/SY), 2)
    nx[:, 0], nx[:, -1] = nx[:, 1], nx[:, -2]
    z = 1/np.sqrt(1+nx**2+ny**2)
    normal = .5+.5*np.stack([nx*z, ny*z, z], axis=2)
    ao = horizons(box(h, 2))
    rough = np.clip(.865 + .107*(1-ao) - .35*(box(reflectance, 2)-1), .78, .98)
    orm = np.stack([ao, rough, np.zeros_like(ao)], axis=2)
    # Box-filter low-frequency channels separately from tangent normals.
    return normal, orm.reshape(TH//4, 2, TW//4, 2, 3).mean((1, 3))


def basecolor(chart, columns, rows, reflectance):
    # Six samples per axis keep the colour join curved at partial stitches.
    # Every 64-row block addresses its own yarn; only surface relief repeats.
    rng = np.random.default_rng(SEED + 3)
    variation = np.clip(1 + .037*rng.standard_normal(chart.shape[:2], dtype=F), .85, 1.15)
    flat = (chart * variation[:, :, None]).reshape(-1, 3)
    out = np.empty((ROWS*SY//6, TW//6, 3), np.uint8)
    for base in range(0, ROWS, TILE):
        index = np.clip(base + rows.astype(np.int32), 0, ROWS-1)*COLS + columns
        block = out[base*SY//6:(base+TILE)*SY//6]
        for i in range(3):
            linear = np.clip(box(flat[:, i][index] * reflectance, 6), 0, 1)
            srgb = np.where(linear < .0031308, linear*12.92, 1.055*linear**(1/2.4)-.055)
            block[:, :, i] = np.rint(srgb * 255).astype(np.uint8)
    return out


def indexed(values, chart):
    """Preserve the exact chart dyes, then fit 256 entries to the wool shades.

    Work on the histogram, first covering infrequent edge mixtures, then
    moving each additional palette entry to its mass-weighted centroid.
    The renderer will still decode an opaque, full-resolution sRGB image.
    """
    colours = np.unique(chart.reshape(-1, 3), axis=0)
    colours = np.where(colours < .0031308, colours*12.92, 1.055*colours**(1/2.4) - .055)
    colours = np.rint(255 * colours).astype(float)
    packed = values.astype(np.int32) @ np.array([65536, 256, 1], np.int32)
    hist = np.bincount(packed.ravel())
    keys = np.flatnonzero(hist)
    weights = hist[keys]
    pixels = np.stack([keys >> 16, (keys >> 8) & 255, keys & 255], axis=1).astype(float)
    fixed = len(colours)
    palette = np.zeros((256, 3))
    palette[:fixed] = colours
    dist = cKDTree(colours).query(pixels)[0]**2
    seed_weights = weights**.43
    for i in range(fixed, 256):
        palette[i] = pixels[np.argmax(dist * seed_weights)]
        dist = np.minimum(dist, np.sum((pixels - palette[i])**2, axis=1))
    for _ in range(8):
        ids = cKDTree(palette).query(pixels)[1]
        denom = np.maximum(np.bincount(ids, weights, minlength=256), 1)
        for i in range(3):
            sums = np.bincount(ids, pixels[:, i] * weights, minlength=256)
            palette[fixed:, i] = (sums / denom)[fixed:]
    palette = np.rint(palette).astype(np.uint8)
    error, ids = cKDTree(palette).query(pixels)
    rmse = math.sqrt(np.average(error**2, weights=weights)/3)
    print(f"Indexed sRGB channel RMSE: {rmse:.3f}/255")
    lut = np.zeros(len(hist), np.uint8)
    lut[keys] = ids
    encoded = Image.fromarray(lut[packed])
    encoded.putpalette(palette.ravel())
    return encoded


def write(path, values, chart=None):
    if values.dtype != np.uint8:
        values = np.rint(255 * np.clip(values, 0, 1)).astype(np.uint8)
    image = indexed(values[::-1], chart) if chart is not None else Image.fromarray(values[::-1])
    image.save(path, compress_level=6)
    print(f"{path.name}: {image.width} x {image.height}, {path.stat().st_size/1048576:.2f} MiB", flush=True)


def bake(chart, dest, side, rgb=False):
    data = load_chart(chart)
    dest.mkdir(parents=True, exist_ok=True)
    start = time.perf_counter()
    coords = coordinates(np.random.default_rng(SEED))
    for name, view in [("front", 1), ("back", -1)]:
        if side != "both" and name != side:
            continue
        x, y, h, reflectance = fibres(view, coords)
        normal, orm = surface(h, reflectance)
        colour = basecolor(data, x, y, reflectance)
        write(dest / (name+"-color.png"), colour, None if rgb else data)
        write(dest / (name+"-normal.png"), normal)
        write(dest / (name+"-orm.png"), orm)
        print(f"Elapsed: {time.perf_counter()-start:.1f} s", flush=True)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--chart", type=Path, default=ROOT/"design"/"chart.json")
    parser.add_argument("--out", type=Path, default=ROOT/"textures")
    parser.add_argument("--side", choices=("front", "back", "both"), default="both")
    parser.add_argument("--rgb", action="store_true", help="Write full RGB colour PNGs without palette compression")
    args = parser.parse_args()
    bake(args.chart, args.out, args.side, args.rgb)
