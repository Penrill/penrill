// Word-style text formatting (engine/text.ts): runs, case changes, layout, SVG and the file format. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TextItem } from '@penrill/core/types'

// Text is measured with a canvas: a stand-in where every letter is half the font size wide.
;(globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = class {
  getContext() {
    return {
      font: '',
      measureText(this: { font: string }, s: string) {
        const px = parseFloat(/([\d.]+)px/.exec(this.font)?.[1] ?? '10')
        return { width: s.length * px * 0.5, fontBoundingBoxAscent: px * 0.9, fontBoundingBoxDescent: px * 0.25 }
      }
    }
  }
}

const T = await import('../src/board/engine/text.ts')
const S = await import('../src/board/engine/serialize.ts')

const box = { minX: 0, minY: 0, maxX: 0, maxY: 0 }
const item = (o: Partial<TextItem>): TextItem => ({ type: 'text', id: 't', z: 1, x: 0, y: 0, text: 'a', size: 20, color: '#1e1e1e', bbox: box, ...o })
const full = (text: string, o: Partial<import('../src/board/engine/text.ts').FullRun> = {}) => ({ text, color: '#1e1e1e', size: 20, ...T.PLAIN, ...o })

test('new formats apply to a range, merge back and read as the common format', () => {
  let runs = [full('Hello world')]
  runs = T.formatRange(runs, 6, 11, { highlight: '#ffe066', strike: true, script: 'sup', outline: '#1971c2' })
  assert.equal(runs.length, 2)
  assert.deepEqual(T.commonFormat(runs, 6, 11), { color: '#1e1e1e', size: 20, ...T.PLAIN, highlight: '#ffe066', strike: true, script: 'sup', outline: '#1971c2' })
  // Mixed: only what both parts share.
  assert.equal(T.commonFormat(runs, 0, 11).strike, undefined)
  // Taking the formats off again joins the text into one plain run.
  runs = T.formatRange(runs, 0, 11, { highlight: '', strike: false, script: '', outline: '' })
  assert.equal(runs.length, 1)
  assert.deepEqual(T.textFields(runs, { color: '#1e1e1e', size: 20 }), { text: 'Hello world', color: '#1e1e1e', size: 20 })
})

test('text fields keep the new formats on their runs only', () => {
  const f = T.textFields([full('E=mc'), full('2', { script: 'sup' }), full(' ok', { highlight: '#ffe066' })], { color: '#000', size: 20 })
  assert.deepEqual(f.runs, [{ text: 'E=mc' }, { text: '2', script: 'sup' }, { text: ' ok', highlight: '#ffe066' }])
  assert.deepEqual(T.fullRuns({ ...f, size: 20, color: '#1e1e1e' })[1], full('2', { script: 'sup' }))
})

test('change case: sentence, lower, upper, each word, toggle; formatting stays where it was', () => {
  const runs = [full('hello WORLD. '), full('next one', { bold: true })]
  const text = (m: import('../src/board/engine/text.ts').CaseMode) => T.caseRange(runs, 0, Infinity, m).map((r) => r.text).join('')
  assert.equal(text('upper'), 'HELLO WORLD. NEXT ONE')
  assert.equal(text('lower'), 'hello world. next one')
  assert.equal(text('title'), 'Hello World. Next One')
  assert.equal(text('sentence'), 'Hello world. Next one')
  assert.equal(text('toggle'), 'HELLO world. NEXT ONE')
  const up = T.caseRange(runs, 0, Infinity, 'upper')
  assert.equal(up[1].bold, true)
  assert.equal(up[1].text, 'NEXT ONE')
  // Only the range changes; a letter whose other case is longer stays.
  assert.equal(T.caseRange([full('abc ß')], 1, 5, 'upper')[0].text, 'aBC ß')
})

test('grow / shrink step along the size list', () => {
  assert.equal(T.stepFontSize(24, 1), 26)
  assert.equal(T.stepFontSize(24, -1), 22)
  assert.equal(T.stepFontSize(25, -1), 24)
  assert.equal(T.stepFontSize(8, -1), 7)
})

test('alignment moves lines inside the box; justify stretches all but a paragraph\'s last line', () => {
  const text = 'ab cd\nabcdefghij\nx'
  const left = T.layoutText(item({ text }))
  const w = left.w
  const centre = T.layoutText(item({ text, align: 'center' }))
  assert.equal(centre.w, w)
  assert.equal(centre.lines[0].pieces[0].x, (w - left.lines[0].w) / 2)
  const right = T.layoutText(item({ text, align: 'right' }))
  assert.equal(right.lines[2].pieces[0].x, w - left.lines[2].w)
  const just = T.layoutText(item({ text, align: 'justify' }))
  const first = just.lines[0].pieces
  assert.equal(first.length, 2)
  assert.ok(Math.abs(first[1].x + first[1].w - w) < 1e-9)
  // The last line stays left.
  assert.equal(just.lines[2].pieces[0].x, 0)
})

test('line spacing makes lines taller; superscript letters are smaller and raised', () => {
  const one = T.layoutText(item({ text: 'a\nb' }))
  const two = T.layoutText(item({ text: 'a\nb', spacing: 2 }))
  assert.ok(Math.abs(two.h - one.h * 2) < 1e-9)
  const sup = T.layoutText(item({ text: 'x2', runs: [{ text: 'x' }, { text: '2', script: 'sup' }] }))
  const [x, two2] = sup.lines[0].pieces
  assert.ok(two2.w < x.w)
  assert.equal(T.drawnSize(two2.run), 20 * T.SCRIPT_SCALE)
  assert.ok(T.scriptRise(two2.run) > 0)
})

test('SVG export draws the highlight behind the letters, outline, strikethrough and raised letters', () => {
  const svg = T.textSvg(
    item({
      text: 'ab2',
      runs: [{ text: 'a' }, { text: 'b', highlight: '#ffe066', strike: true, outline: '#1971c2' }, { text: '2', script: 'sup' }]
    })
  )
  assert.ok(svg.startsWith('<g><rect'))
  assert.ok(svg.includes('fill="#ffe066"'))
  assert.ok(svg.includes('text-decoration="line-through"'))
  assert.ok(svg.includes('paint-order="stroke"'))
  assert.ok(svg.includes(`font-size="${Math.round(20 * T.SCRIPT_SCALE * 100) / 100}"`))
  assert.ok(svg.indexOf('<rect') < svg.indexOf('<text'))
})

test('richer text needs version 16, reads back, and drops bad values; older text files still open', () => {
  const cam = { x: 0, y: 0, zoom: 1 }
  const rich = item({
    text: 'Hi x2',
    align: 'center',
    spacing: 1.5,
    runs: [{ text: 'Hi', highlight: '#ffe066', outline: '#1971c2', strike: true }, { text: ' x' }, { text: '2', script: 'sub' }]
  })
  const f = S.serializeBoard({ items: [rich], background: 'dots', camera: cam })
  assert.equal(f.version, 16)
  const back = S.deserializeBoard(JSON.parse(JSON.stringify(f))).items[0] as TextItem
  assert.equal(back.align, 'center')
  assert.equal(back.spacing, 1.5)
  assert.deepEqual(back.runs, rich.runs)
  // Plain text stays readable by older apps.
  assert.equal(S.serializeBoard({ items: [item({ text: 'plain' })], background: 'dots', camera: cam }).version, 6)
  // Junk in a file is dropped, not kept.
  const bad = S.deserializeBoard({
    ...f,
    items: [{ ...f.items[0], align: 'middle', spacing: -2, runs: [{ text: 'Hi x', script: 'up', highlight: 5 }, { text: '2' }] }]
  } as never).items[0] as TextItem
  assert.equal(bad.align, undefined)
  assert.equal(bad.spacing, undefined)
  assert.deepEqual(bad.runs, [{ text: 'Hi x' }, { text: '2' }])
  // A version 5 file with formatted runs opens as before.
  const v5 = S.deserializeBoard({
    format: 'inkboard',
    version: 5,
    background: 'dots',
    camera: cam,
    assets: {},
    items: [{ type: 'text', id: 'o', z: 1, x: 0, y: 0, text: 'old', size: 24, color: '#1e1e1e', runs: [{ text: 'ol', bold: true }, { text: 'd', underline: true }] }]
  } as never).items[0] as TextItem
  assert.deepEqual(v5.runs, [{ text: 'ol', bold: true }, { text: 'd', underline: true }])
  assert.equal(v5.align, undefined)
})
