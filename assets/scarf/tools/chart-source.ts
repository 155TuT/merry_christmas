// Caramel Chestnut. The coordinate convention matches design/chart.json.
export interface Chart {
  width: number
  height: number
  rows: string[]
  colors: Record<string, string>
}

export const primary = { s: '#d48a4e', b: '#924826', r: '#9c3e26', g: '#123f37', y: '#ffbd29' }
const W = 45,
  mid = 22,
  end = 64,
  span = 96

function palette(swatches: typeof primary) {
  // Match the original design's display-referred interpolation. Round once, at the end.
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const hex = (values: number[]) =>
    '#' + values.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')
  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t)
  const [sand, bark, red, green, gold] = (['s', 'b', 'r', 'g', 'y'] as const).map((id) => rgb(swatches[id]))
  const shade = [26, 28, 31]
  const milk = mix([255, 235, 196], [255, 255, 255], 0.13)
  return {
    s: hex(sand),
    b: hex(bark),
    c: hex(milk),
    o: hex(mix(bark, shade, 0.37)),
    l: hex(mix(sand, bark, 0.32)),
    i: hex(mix(milk, sand, 0.22)),
    f: hex(mix(red, bark, 0.22)),
    r: hex(red),
    g: hex(green),
    y: hex(gold),
    z: hex(mix(gold, bark, 0.41)),
    R: hex(mix(red, shade, 0.26)),
    G: hex(mix(green, shade, 0.29)),
    h: '#302d30',
    d: '#19191f',
    t: '#4d4744',
    a: '#bcbbb1',
    v: '#87887f',
    m: '#e8e7dd',
    p: '#ffcca9',
    q: '#df9f7c',
    e: '#18151c',
    w: '#fff9ed',
    u: '#bea6db',
    j: '#927daa',
    k: '#532e61',
    n: '#ddd0eb',
    x: '#695579',
  }
}

type Stitch = (distance: number, row: number, offset: number) => string

export function makeChart(swatches = primary): Chart {
  const rows = (n: number, fn: Stitch) =>
    Array.from({ length: n }, (_, y) =>
      Array.from({ length: W }, (_, i) => fn(Math.abs(i - mid), y, i - mid)),
    )
  function rail(x: number, y: number) {
    if (x === 22) return 'b'
    if (x === 21) return 'l'
    if (x === 16) return 'o'
    if (x === 15) return 'i'
    const u = Math.abs(x - 19),
      v = Math.abs(((y + 6) % 12) - 6)
    if (u === 2) return 's'
    if (!u && !v) return 'c'
    if (u + v === 2 || (u === 1 && v === 0)) return 'b'
    if (!u && v === 5) return 'o'
    if (u === 1 && v === 6) return 'i'
    return 's'
  }
  function bands(x: number, y: number) {
    if (x >= 16) return rail(x, y)
    if (x === 15) return 'i'
    const dx = Math.abs((x % 8) - (x % 8 >= 4 ? 8 : 0)),
      dy = Math.abs(y - 3)
    if (y === 0 || y === 6) return 'o'
    if (y === 1 || y === 5) return dx === 0 ? 'y' : 'i'
    if (dx + dy === 0) return 'y'
    if (dx + dy < 3) return x < 4 ? 'r' : x < 12 ? 'g' : 'r'
    if (dx + dy === 3) return 'c'
    return 'b'
  }
  function accent(x: number, y: number, center: string, rim: string, petal: string) {
    const dx = Math.abs(x),
      dy = Math.abs(y)
    if (dx > 3 || dy > 4) return null
    if (dx === 0 && dy === 0) return center
    if (dx + dy === 1) return rim
    if (dx === 0 || dy === 0 || (dx === 1 && dy <= 2) || (dx === 2 && dy === 2)) return petal
    return null
  }
  function medallions() {
    return rows(span, (x, y) => {
      if (x >= 15) return rail(x, y)
      const phase = y < 48,
        core = phase ? 'r' : 'g',
        ring = phase ? 'g' : 'r'
      const other = phase ? 'G' : 'R',
        bold = phase ? 'R' : 'G'
      const t = Math.abs((y % 48) - 23.5),
        h = Math.floor((t + 0.1) * 0.79),
        d = x + h
      if (d <= 5) return 'y'
      if (d === 6) return bold
      if (d <= 10) {
        if (((x === 8 && h === 0) || (x === 0 && h === 8)) && d === 8) return 'c'
        if (x === 4 && h === 4) return 'i'
        return core
      }
      if (d === 11) return 'i'
      if (d <= 14) return d === 14 ? other : ring
      if (d === 15) return 'c'
      if ((x === 0 && h <= 18) || (d <= 17 && (x === 7 || h === 7))) return 'i'
      if (d === 16 && (x === 3 || h === 3 || x === 6 || h === 6)) return ring
      const sy = y % 48 < 24 ? y % 48 : (y % 48) - 48
      const flower = accent(x - 10, sy, 'y', 'r', 'i')
      if (flower) return flower
      if (x === 4 && sy === 0) return 'y'
      if (x === 13 && Math.abs(sy) === 8) return 'y'
      return 'f'
    })
  }
  // Both are authored as seen when hanging. B is the second, lavender-haired doll.
  function endPanel(B: boolean) {
    const top = B ? 'a' : 'h',
      low = B ? 'v' : 'd',
      light = B ? 'm' : 't',
      fur = B ? 'u' : 'a',
      fuzz = B ? 'n' : 'm',
      flank = B ? 'j' : 'v'
    return rows(end, (x, y, signed) => {
      if (y < 7) return bands(x, y)
      if (y >= 54 && y <= 60) return bands(x, y - 54)
      if (y > 60) return y === 63 ? 'b' : y === 62 ? 'l' : 's'
      if (x >= 15) return rail(x, y)
      const t = y - 10
      let bg = 's'
      const corner = Math.min(y - 7, 53 - y)
      if (x - corner >= 10) bg = x - corner === 10 ? 'i' : x - corner === 12 ? 'y' : B ? 'r' : 'g'
      if (x === 13 && (t === 4 || t === 33)) bg = 'z'
      if (t >= 34 && t <= 40) {
        if (t <= 38 && x <= 6) return t === 38 ? low : top
        if (t >= 39 && x >= 2 && x <= 5) return t === 40 || x === 5 ? low : top
      }
      if (t >= 29 && t <= 37 && x <= 8) {
        if (x === 8 && t < 33) return bg
        if (x >= 6 && t >= 35) return t === 37 ? 'q' : 'p'
        if (B && signed >= 3 && signed <= 5 && t < 37) return t === 36 ? 'x' : 'j'
        if (x === 0) return B ? 'm' : 'v'
        if (x === 5 || x === 8) return low
        return top
      }
      if (t >= 0 && t <= 30) {
        const width =
          t < 4
            ? -1
            : t === 4
              ? 4
              : t === 5
                ? 6
                : t === 6
                  ? 8
                  : t === 7
                    ? 9
                    : t === 8
                      ? 10
                      : t < 12
                        ? 11
                        : t < 26
                          ? 12
                          : t < 29
                            ? 11
                            : 9
        if (t <= 10) {
          const a = [8, 7, 7, 6, 5, 4, 4, 3, 3, 2, 2][t],
            b = [8, 9, 9, 10, 10, 10, 11, 11, 11, 11, 11][t]
          if (x >= a && x <= b) {
            if (t >= 3 && t <= 6 && x >= 8 - (t - 3) * 0.5 && x <= 8) return light
            return x === b || (x === a && t < 5) ? low : top
          }
        }
        if (x <= width) {
          let face: string = top
          if (x === width || t >= 27) face = low
          if ((t === 10 && x <= 6) || (t === 11 && x >= 6 && x <= 8) || (t === 12 && x === 9)) face = light
          const hair =
            t === 12
              ? 4
              : t === 13
                ? 7
                : t === 14
                  ? 8
                  : t === 15
                    ? 9
                    : t >= 16 && t <= 26
                      ? 10
                      : t === 27
                        ? 9
                        : t === 28
                          ? 7
                          : -1
          if (x <= hair) {
            face = x >= hair - 1 || t >= 27 ? flank : fur
            if ((t === 14 && x >= 2 && x <= 4) || (t === 15 && x === 6) || (t === 16 && x === 1)) face = fuzz
            if ((t === 16 && x === 5) || (t === 17 && x === 1)) face = flank
          }
          const start = [18, 18, 19, 18, 18, 17, 18, 19, 21][x]
          if (x <= 8 && t >= start && t <= 27 - (x === 8 ? 2 : x === 7 ? 1 : 0)) {
            face = t === start || x === 8 || t === 27 ? 'q' : 'p'
            if (x >= 3 && x <= 5 && t >= 20 && t <= 24) face = B ? 'k' : 'e'
            if (x === 4 && t === 20) face = B ? 'j' : 't'
            // Keep the peach chin and its shading above the lavender collar.
          }
          if (t >= 26 && t <= 30 && x >= 8 && x <= 10) face = x === 10 ? flank : fur
          if (B && t >= 28 && x <= 9) return t === 28 || t === 30 ? 'j' : 'u'
          if (!B && t >= 29 && x <= 7) face = 't'
          return face
        }
      }
      return bg
    }).map((row, y) =>
      row.map((col, i) => {
        const x = Math.abs(i - mid),
          t = y - 10
        if (y >= 54 || y < 7 || x >= 15) return col
        if (!B) {
          if (t >= 28 && t <= 32 && x <= 6 && x >= Math.abs(t - 30) * 2)
            return x === 6 || t === 32 ? 'm' : 'w'
          if (t >= 29 && t <= 31 && x <= 1) return t === 31 ? 'a' : 'm'
          if (t >= 32 && t <= 34 && x === t - 31) return 'w'
        } else {
          if (t >= 28 && t <= 32 && x <= 8)
            return t === 28 ? 'n' : t === 32 ? 'j' : t === 31 && x % 3 === 1 ? 'j' : 'u'
        }
        if (x >= 11 && (t < 8 || t > 31)) {
          const d = Math.abs(x - 11) + Math.abs(t - (t < 8 ? 5 : 36))
          if (d === 0) return 'y'
          if (d === 1) return 'b'
        }
        return col
      }),
    )
  }
  // U is viewed from the first doll. V goes from its feet toward the other end.
  const first = endPanel(false)
    .reverse()
    .map((r) => r.join(''))
  const second = endPanel(true).map((r) => r.reverse().join(''))
  const repeat = medallions().map((r) => r.reverse().join(''))
  return {
    width: W,
    height: 2 * end + 8 * span,
    rows: [...first, ...Array<string[]>(8).fill(repeat).flat(), ...second],
    colors: palette(swatches),
  }
}
