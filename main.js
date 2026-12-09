import './style.css'
import tracerSource from './tracer.py?raw'

const MAX_STEPS = 2000  // a program that runs longer than this is stopped

const $ = (id) => document.getElementById(id)
const code = $('code')
const gutter = $('gutter')
const linehl = $('linehl')
const pos = $('pos')
const runBtn = $('run')
const output = $('output')
const viz = $('viz')
const prevBtn = $('prev')
const playBtn = $('play')
const nextBtn = $('next')
const slider = $('slider')
const stepLabel = $('step-label')
const speedSel = $('speed')

let pyodide = null   // the Python runtime, filled in once it has loaded
let running = false  // true while the program is being traced
let trace = null     // { steps, output, error, truncated } from tracer.py
let stepIdx = 0      // which step is on screen
let timer = null     // playback timer
let hlLine = 0       // line currently highlighted in the editor

// small helper to build HTML elements
function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

// ---------- Editor helpers ----------

function updateGutter() {
  const lines = code.value.split('\n').length
  let text = ''
  for (let i = 1; i <= lines; i++) text += i + '\n'
  gutter.textContent = text
  gutter.scrollTop = code.scrollTop
}

function updatePos() {
  const before = code.value.slice(0, code.selectionStart).split('\n')
  pos.textContent = 'Ln ' + before.length + ', Col ' + before[before.length - 1].length
}

// Draw the coloured bar behind the line that is currently executing
function positionHighlight() {
  if (!hlLine) { linehl.style.display = 'none'; return }
  const cs = getComputedStyle(code)
  const lh = parseFloat(cs.lineHeight)
  const y = parseFloat(cs.paddingTop) + (hlLine - 1) * lh
  linehl.style.display = 'block'
  linehl.style.left = gutter.offsetWidth + 'px'
  linehl.style.top = (y - code.scrollTop) + 'px'
  linehl.style.height = lh + 'px'
}

function highlightLine(line) {
  hlLine = line
  const cs = getComputedStyle(code)
  const lh = parseFloat(cs.lineHeight)
  const y = parseFloat(cs.paddingTop) + (line - 1) * lh
  // scroll the editor if the line is out of view
  if (y < code.scrollTop || y + lh > code.scrollTop + code.clientHeight) {
    code.scrollTop = Math.max(0, y - code.clientHeight / 2)
  }
  positionHighlight()
}

// ---------- Python runtime (Pyodide) ----------

async function initPython() {
  runBtn.disabled = true
  runBtn.textContent = 'Loading...'
  output.textContent = 'Loading Python (about 10 MB, first visit only)...'
  try {
    pyodide = await loadPyodide()
    pyodide.runPython(tracerSource)  // defines run_traced() from tracer.py
    const version = pyodide.runPython('import sys; sys.version.split()[0]')
    output.textContent = 'Python ' + version + ' is ready. Press Run (F5).'
    runBtn.textContent = 'Run (F5)'
    runBtn.disabled = false
  } catch (err) {
    output.textContent = 'Could not load Python. Check your internet connection and refresh.\n\n' + err
    runBtn.textContent = 'Unavailable'
  }
}

// ---------- Drawing values ----------

function renderValue(v) {
  if (v.t === 'list' || v.t === 'tuple' || v.t === 'set' || v.t === 'deque') return renderSeq(v)
  if (v.t === 'dict') return renderDict(v)
  if (v.t === 'obj') return renderObj(v)
  let text = v.v
  if (v.t === 'str') text = "'" + v.v + "'"
  if (v.t === 'func') text = 'function ' + v.v
  return el('span', 'scalar t-' + v.t, text)
}

// list / tuple / set / deque: a row of boxes with index numbers underneath
function renderSeq(v) {
  const box = el('div', 'seq k-' + v.t)
  box.appendChild(el('div', 'kind', v.t))
  const row = el('div', 'cells')
  if (v.items.length === 0) row.appendChild(el('div', 'cell empty', 'empty'))
  v.items.forEach((item, i) => {
    const cell = el('div', 'cell')
    cell.appendChild(renderValue(item))
    if (v.t !== 'set') cell.appendChild(el('div', 'idx', String(i)))
    row.appendChild(cell)
  })
  if (v.more > 0) row.appendChild(el('div', 'cell more', '+' + v.more + ' more'))
  box.appendChild(row)
  return box
}

// dict: key -> value rows
function renderDict(v) {
  const box = el('div', 'pairs')
  box.appendChild(el('div', 'kind', 'dict'))
  if (v.items.length === 0) box.appendChild(el('div', 'cell empty', 'empty'))
  v.items.forEach(([k, val]) => {
    const row = el('div', 'prow')
    const key = el('div', 'pkey')
    key.appendChild(renderValue(k))
    const value = el('div', 'pval')
    value.appendChild(renderValue(val))
    row.append(key, value)
    box.appendChild(row)
  })
  if (v.more > 0) box.appendChild(el('div', 'cell more', '+' + v.more + ' more'))
  return box
}

// instance of a class: field -> value rows
function renderObj(v) {
  const box = el('div', 'pairs obj')
  box.appendChild(el('div', 'kind', v.cls))
  v.fields.forEach(([name, val]) => {
    const row = el('div', 'prow')
    row.appendChild(el('div', 'pkey', name))
    const value = el('div', 'pval')
    value.appendChild(renderValue(val))
    row.appendChild(value)
    box.appendChild(row)
  })
  return box
}

// ---------- Showing one step ----------

function fullOutput() {
  let text = trace.output
  if (trace.error) text += (text && !text.endsWith('\n') ? '\n' : '') + trace.error
  if (trace.truncated) {
    text += (text && !text.endsWith('\n') ? '\n' : '') +
      '[Stopped: the program ran for more than ' + MAX_STEPS + ' steps]'
  }
  return text || '(the program finished with no output)'
}

function renderFrames(i) {
  const step = trace.steps[i]
  const prev = i > 0 ? trace.steps[i - 1] : null
  viz.innerHTML = ''
  let currentEl = null

  step.frames.forEach((fr, k) => {
    const isCurrent = k === step.frames.length - 1
    const card = el('div', 'frame' + (isCurrent ? ' current' : ''))
    card.appendChild(el('div', 'frame-title', fr.name === '<module>' ? 'Global variables' : fr.name + '()'))

    // which variables changed since the previous step?
    const pf = prev && prev.frames[k] && prev.frames[k].name === fr.name ? prev.frames[k] : null
    const before = {}
    if (pf) pf.vars.forEach(([n, v]) => { before[n] = JSON.stringify(v) })

    if (fr.vars.length === 0) card.appendChild(el('div', 'muted', '(no variables yet)'))
    fr.vars.forEach(([name, val]) => {
      const changed = !pf || before[name] !== JSON.stringify(val)
      const row = el('div', 'var' + (changed ? ' changed' : ''))
      row.appendChild(el('div', 'vname', name))
      const value = el('div', 'vval')
      value.appendChild(renderValue(val))
      row.appendChild(value)
      card.appendChild(row)
    })

    if (isCurrent && step.event === 'return') {
      const ret = el('div', 'var changed retrow')
      ret.appendChild(el('div', 'vname', 'returns'))
      const value = el('div', 'vval')
      value.appendChild(renderValue(step.ret))
      ret.appendChild(value)
      card.appendChild(ret)
    }

    viz.appendChild(card)
    if (isCurrent) currentEl = card
  })
  if (currentEl) currentEl.scrollIntoView({ block: 'nearest' })
}

function showStep(i) {
  const n = trace.steps.length
  stepIdx = Math.max(0, Math.min(n - 1, i))
  const step = trace.steps[stepIdx]
  const last = stepIdx === n - 1

  slider.value = stepIdx
  stepLabel.textContent = 'Step ' + (stepIdx + 1) + ' of ' + n +
    (step.event === 'end' ? ' - program finished' : ' - line ' + step.line) +
    (step.event === 'return' ? ' (returning)' : '')
  prevBtn.disabled = stepIdx === 0
  nextBtn.disabled = last

  if (step.event === 'end') { hlLine = 0; positionHighlight() } else highlightLine(step.line)
  output.textContent = last ? fullOutput() : trace.output.slice(0, step.out)
  renderFrames(stepIdx)
}

// ---------- Playback ----------

function stopPlay() {
  clearTimeout(timer)
  timer = null
  playBtn.textContent = 'Play'
}

function play() {
  if (!trace || trace.steps.length === 0) return
  if (stepIdx >= trace.steps.length - 1) showStep(0)  // replay from the start
  playBtn.textContent = 'Pause'
  const tick = () => {
    if (stepIdx >= trace.steps.length - 1) { stopPlay(); return }
    showStep(stepIdx + 1)
    timer = setTimeout(tick, Number(speedSel.value))
  }
  timer = setTimeout(tick, Number(speedSel.value))
}

function setControls(enabled) {
  playBtn.disabled = !enabled
  slider.disabled = !enabled
  prevBtn.disabled = !enabled
  nextBtn.disabled = !enabled
}

// Forget the current trace (used when the student edits the code)
function clearTrace() {
  stopPlay()
  trace = null
  hlLine = 0
  positionHighlight()
  setControls(false)
  slider.max = 0
  slider.value = 0
  stepLabel.textContent = 'No steps yet'
  viz.innerHTML = ''
}

// ---------- Running the program ----------

function run() {
  if (!pyodide || running) return
  running = true
  runBtn.disabled = true
  clearTrace()

  try {
    trace = JSON.parse(pyodide.globals.get('run_traced')(code.value, MAX_STEPS))
  } catch (err) {
    trace = null
    output.textContent = 'Internal error: ' + err
    running = false
    runBtn.disabled = false
    return
  }

  running = false
  runBtn.disabled = false

  if (trace.steps.length === 0 || (trace.steps.length === 1 && trace.steps[0].event === 'end')) {
    output.textContent = fullOutput()
    viz.innerHTML = '<div class="viz-note">Nothing to visualize.</div>'
    trace = null
    return
  }

  slider.max = trace.steps.length - 1
  setControls(true)
  showStep(0)
  play()  // start the animation automatically
}

// ---------- Events ----------

runBtn.addEventListener('click', run)

prevBtn.addEventListener('click', () => { stopPlay(); showStep(stepIdx - 1) })
nextBtn.addEventListener('click', () => { stopPlay(); showStep(stepIdx + 1) })
playBtn.addEventListener('click', () => { timer ? stopPlay() : play() })
slider.addEventListener('input', () => { stopPlay(); showStep(Number(slider.value)) })

code.addEventListener('input', () => {
  updateGutter()
  updatePos()
  if (trace) clearTrace()  // the old trace no longer matches the code
})
code.addEventListener('scroll', () => { gutter.scrollTop = code.scrollTop; positionHighlight() })
code.addEventListener('keyup', updatePos)
code.addEventListener('click', updatePos)

code.addEventListener('keydown', (e) => {
  // Tab inserts 4 spaces (Python style) instead of leaving the editor
  if (e.key === 'Tab') {
    e.preventDefault()
    const s = code.selectionStart
    const end = code.selectionEnd
    code.value = code.value.slice(0, s) + '    ' + code.value.slice(end)
    code.selectionStart = code.selectionEnd = s + 4
    updateGutter()
    updatePos()
    if (trace) clearTrace()
  }
  // F5 (same as IDLE) or Ctrl+Enter runs the code
  if (e.key === 'F5' || (e.ctrlKey && e.key === 'Enter')) {
    e.preventDefault()
    run()
  }
})

updateGutter()
updatePos()
initPython()