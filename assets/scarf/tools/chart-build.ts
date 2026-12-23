import { readFile, writeFile } from 'node:fs/promises'
import spec from '../design/spec.json' with { type: 'json' }
import { makeChart, type Chart } from './chart-source.ts'

function vectorChart(chart: Chart) {
  const { width, height, rows, colors } = chart
  const { widthCm, lengthCm } = spec
  const title = (spec.title + ' · ' + spec.colorway)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
  const outline = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' +
      widthCm * 10 +
      'mm" height="' +
      lengthCm * 10 +
      'mm" viewBox="0 0 ' +
      width +
      ' ' +
      height +
      '" preserveAspectRatio="none" shape-rendering="crispEdges">',
    '<title>' + title + '</title>',
    '<desc>正面展开色稿。首端在底部，末端在顶部。含边花，不含流苏。</desc>',
    '<defs>',
  ]
  // Use horizontal runs, merging repeated motifs without resampling a single stitch.
  const sections = new Map<string, string>()
  const instances = []
  for (const area of spec.sections) {
    for (let n = 0; n < area.count; n++) {
      const start = area.start + n * area.rows
      const data = rows.slice(start, start + area.rows).reverse()
      const key = data.join('')
      if (!sections.has(key)) {
        const id = 'panel-' + (sections.size + 1)
        sections.set(key, id)
        const parts = new Map<string, string>()
        data.forEach((line, j) => {
          for (let u = 0; u < width;) {
            const token = line[u]
            let end = u + 1
            while (end < width && line[end] === token) end++
            const dx = end - u
            const run = 'M' + u + ' ' + j + 'h' + dx + 'v1h-' + dx + 'Z'
            parts.set(token, (parts.get(token) || '') + run)
            u = end
          }
        })
        outline.push('<g id="' + id + '">')
        for (const [token, path] of parts) {
          outline.push('  <path data-symbol="' + token + '" fill="' + colors[token] + '" d="' + path + '"/>')
        }
        outline.push('</g>')
      }
      instances.push(
        '<use xlink:href="#' + sections.get(key) + '" y="' + (height - start - area.rows) + '"/>',
      )
    }
  }
  return [...outline, '</defs>', ...instances, '</svg>', ''].join('\n')
}

const input = new URL('../design/chart.json', import.meta.url)
const output = new URL('../design/chart.svg', import.meta.url)
const [mode, ...extra] = process.argv.slice(2)
if (extra.length || (mode && mode !== '--from-source')) {
  throw new Error('Usage: node assets/scarf/tools/chart-build.ts [--from-source]')
}

// Editing a stitch or dye in chart.json must survive a normal SVG export.
const chart: Chart = mode ? makeChart() : JSON.parse(await readFile(input, 'utf8'))
const { width, height, rows, colors } = chart
const { gauge, sections } = spec
if (
  width !== (spec.widthCm * gauge.stitches) / gauge.sampleCm ||
  height !== (spec.lengthCm * gauge.rows) / gauge.sampleCm ||
  height !== sections.reduce((sum, part) => sum + part.rows * part.count, 0) ||
  rows.length !== height
) {
  throw new Error('Stitch count does not match design/spec.json')
}
for (const [symbol, dye] of Object.entries(colors)) {
  if (!/^[A-Za-z]$/.test(symbol) || !/^#[0-9a-f]{6}$/i.test(dye))
    throw new Error('Invalid yarn colour ' + symbol)
}
rows.forEach((row, i) => {
  if (
    typeof row !== 'string' ||
    row.length !== width ||
    [...row].some((symbol) => !Object.hasOwn(colors, symbol))
  ) {
    throw new Error('Invalid stitches at row ' + i)
  }
})
const svg = vectorChart(chart)
if (mode) await writeFile(input, JSON.stringify(chart, null, 2) + '\n')
await writeFile(output, svg)
