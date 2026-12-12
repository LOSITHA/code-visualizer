import './style.css'
import tracerSource from './tracer.py?raw'
import analyzerSource from './analyzer.py?raw'
import { EXAMPLES } from './examples.js'

const MAX_STEPS = 2000        // a program that runs more than this many lines is stopped
const RUN_TIMEOUT_MS = 10000  // a program that runs longer than this many milliseconds is stopped

const $ = (id) => document.getElementById(id)
const code = $('code')
const gutter = $('gutter')
const linehl = $('linehl')
const pos = $('pos')
const runBtn = $('run')
const stopBtn = $('stop')
const examplesSel = $('examples')
const inputBox = $('inputbox')
const stdinEl = $('stdin')
const hintEl = $('hint')
const analyzeBtn = $('analyze')
const speedDlg = $('speed-dialog')
const sp = {
  msg: $('speed-msg'), form: $('speed-form'), func: $('speed-func'), kind: $('speed-kind'),
  extraWrap: $('speed-extra-wrap'), extra: $('speed-extra'), go: $('speed-go'),
  status: $('speed-status'), result: $('speed-result'), close: $('speed-close'),
}
const output = $('output')
const viz = $('viz')
const prevBtn = $('prev')
const playBtn = $('play')
const nextBtn = $('next')
const slider = $('slider')
const stepLabel = $('step-label')
const speedSel = $('speed')

let worker = null     // the background thread that runs Python
let state = 'loading'  // 'loading' (Python starting) | 'idle' (ready) | 'running'
let runTimer = null  // stops programs that run too long
let runSource = ''   // the code that was sent to the worker
let runStdin = ''    // the Input box text that was sent with it
let restartNote = '' // message to keep on screen while Python restarts
let analysisPending = false  // true while the Big-O analyzer is measuring
let speedFunctions = []      // functions the analyzer can test
let trace = null     // { steps, output, error, truncated } from tracer.py
let stepIdx = 0      // which step is on screen
let timer = null     // playback timer
let hlLine = 0       // line currently highlighted in the editor
const viewPref = new Map()  // variable name -> 'array' | 'stack' | 'queue' (chosen by the student)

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

// The "Hint" box under the Output: a plain-English tip about an error
function setHint(text) {
  hintEl.innerHTML = ''
  if (text) {
    hintEl.appendChild(el('strong', '', 'Hint'))
    hintEl.appendChild(document.createTextNode(text))
  }
  hintEl.hidden = !text
}

// Show the Input box only when the program asks for input
function updateInputVisibility() {
  inputBox.hidden = !/\binput\s*\(|sys\.stdin|\bstdin\b/.test(code.value)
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

// ---------- Python runtime (runs in a Web Worker) ----------

// The three states of the Run / Stop buttons
function setState(next) {
  state = next
  runBtn.disabled = next !== 'idle'
  runBtn.textContent = next === 'loading' ? 'Loading...' : next === 'running' ? 'Running...' : 'Run (F5)'
  stopBtn.hidden = next !== 'running'
  analyzeBtn.disabled = next !== 'idle'
}

// Python runs in a separate thread (public/worker.js), so a slow program
// can never freeze the page, and the Stop button can always end it.
function startWorker() {
  setState('loading')
  if (!restartNote) output.textContent = 'Loading Python (about 10 MB, first visit only)...'
  worker = new Worker(import.meta.env.BASE_URL + 'worker.js', { type: 'module' })
  worker.onmessage = (e) => handleWorkerMessage(e.data)
  worker.onerror = (e) => {
    output.textContent = 'Could not load Python. Check your internet connection and refresh.\n\n' + (e.message || '')
    runBtn.textContent = 'Unavailable'
  }
  worker.postMessage({ type: 'init', tracer: tracerSource, analyzer: analyzerSource })
}

function handleWorkerMessage(msg) {
  if (msg.type === 'ready') {
    setState('idle')
    output.textContent = restartNote
      ? restartNote + '\n\nPython restarted. Press Run (F5).'
      : 'Python ' + msg.version + ' is ready. Press Run (F5).'
    restartNote = ''
  } else if (msg.type === 'result') {
    finishRun(msg.result)
  } else if (msg.type === 'functions') {
    showFunctions(JSON.parse(msg.result))
  } else if (msg.type === 'analysis') {
    clearTimeout(runTimer)
    analysisPending = false
    setState('idle')
    showAnalysis(JSON.parse(msg.result))
  } else if (msg.type === 'error') {
    clearTimeout(runTimer)
    if (msg.phase === 'init') {
      output.textContent = 'Could not load Python.\n\n' + msg.message
      runBtn.textContent = 'Unavailable'
    } else if (msg.phase === 'analyze' || msg.phase === 'functions') {
      analysisPending = false
      setState('idle')
      sp.go.disabled = false
      sp.msg.hidden = false
      sp.msg.textContent = 'The analysis failed: ' + msg.message
      sp.status.hidden = true
    } else {
      output.textContent = 'Internal error: ' + msg.message
      setState('idle')
    }
  }
}

// Stop the program: end the worker thread and start a fresh one
function stopRun(message) {
  clearTimeout(runTimer)
  analysisPending = false
  if (speedDlg.open) speedDlg.close()
  worker.terminate()
  restartNote = message
  output.textContent = message + '\n\nRestarting Python...'
  clearTrace()
  viz.innerHTML = '<div class="viz-note">The run was stopped.</div>'
  startWorker()
}

// ---------- Drawing values ----------

function renderValue(v) {
  if (v.t === 'list' || v.t === 'tuple' || v.t === 'set' || v.t === 'deque') return renderSeq(v)
  if (v.t === 'dict') return renderDict(v)
  if (v.t === 'obj') return isTreeNode(v) ? renderTree(v) : isLinkedNode(v) ? renderLinked(v) : renderObj(v)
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


// ---------- Stacks, queues and linked lists ----------

// short text for a value, used in the push/pop badges
function shortText(v) {
  if (v.t === 'str') return "'" + v.v + "'"
  if (v.t === 'list' || v.t === 'tuple' || v.t === 'deque') return '[...]'
  if (v.t === 'dict') return '{...}'
  if (v.t === 'set') return '{...}'
  if (v.t === 'obj') return v.cls
  return v.v
}

// Compare a list with its previous step and say what was done to it
function listOp(prevV, curV, view) {
  if (!prevV || !curV || !prevV.items || !curV.items) return ''
  const a = prevV.items.map((x) => JSON.stringify(x))
  const b = curV.items.map((x) => JSON.stringify(x))
  const same = (x, y) => x.length === y.length && x.every((s, i) => s === y[i])
  const lastOf = (v) => shortText(v.items[v.items.length - 1])
  if (b.length === a.length + 1 && same(a, b.slice(0, -1))) {
    return (view === 'stack' ? 'push ' : 'enqueue ') + lastOf(curV)
  }
  if (b.length === a.length - 1 && same(b, a.slice(0, -1))) {
    return (view === 'stack' ? 'pop ' : 'remove from rear ') + lastOf(prevV)
  }
  if (b.length === a.length - 1 && same(b, a.slice(1))) {
    return (view === 'queue' ? 'dequeue ' : 'remove first ') + shortText(prevV.items[0])
  }
  if (b.length === a.length + 1 && same(a, b.slice(1))) {
    return 'insert at front ' + shortText(curV.items[0])
  }
  return ''
}

// A variable called "stack" is drawn as a stack, "queue" or a deque as a queue
function defaultView(name, v) {
  if (v.t === 'deque') return 'queue'
  if (/stack/i.test(name)) return 'stack'
  if (/queue|^q$/i.test(name)) return 'queue'
  return 'array'
}

// Array / Stack / Queue buttons above a list
function renderTabs(name, view) {
  const tabs = el('div', 'viewtabs')
  ;['array', 'stack', 'queue'].forEach((kind) => {
    const b = el('button', kind === view ? 'active' : '', kind)
    b.addEventListener('click', () => {
      viewPref.set(name, kind)
      if (trace) renderFrames(stepIdx)
    })
    tabs.appendChild(b)
  })
  return tabs
}

// Top-level variable: lists and deques get the view buttons, the rest is drawn as before
function renderTop(name, val, prevVal) {
  if (val.t !== 'list' && val.t !== 'deque') return renderValue(val)
  const view = viewPref.get(name) || defaultView(name, val)
  const wrap = el('div', 'viewwrap')
  wrap.appendChild(renderTabs(name, view))
  if (view === 'stack') wrap.appendChild(renderStack(val, prevVal))
  else if (view === 'queue') wrap.appendChild(renderQueue(val, prevVal))
  else wrap.appendChild(renderSeq(val))
  return wrap
}

function viewHead(label, op) {
  const head = el('div', 'viewhead')
  head.appendChild(el('span', 'kind', label))
  if (op) head.appendChild(el('span', 'op', op))
  return head
}

// Stack: boxes piled up, the last item is the top
function renderStack(v, prevV) {
  const box = el('div', 'stackview')
  box.appendChild(viewHead('stack', listOp(prevV, v, 'stack')))
  const col = el('div', 'scol')
  if (v.more > 0) col.appendChild(el('div', 'sitem more', '+' + v.more + ' more (top not shown)'))
  if (v.items.length === 0) col.appendChild(el('div', 'sitem empty', '(empty)'))
  for (let i = v.items.length - 1; i >= 0; i--) {
    const isTop = i === v.items.length - 1 && v.more === 0
    const item = el('div', 'sitem' + (isTop ? ' top' : ''))
    item.appendChild(renderValue(v.items[i]))
    if (isTop) item.appendChild(el('span', 'toptag', 'top'))
    col.appendChild(item)
  }
  box.appendChild(col)
  return box
}

// Queue: a tube, items leave from the front (index 0) and join at the rear
function renderQueue(v, prevV) {
  const box = el('div', 'queueview')
  box.appendChild(viewHead(v.t === 'deque' ? 'deque' : 'queue', listOp(prevV, v, 'queue')))
  const row = el('div', 'qrow')
  if (v.items.length === 0) row.appendChild(el('div', 'qitem empty', '(empty)'))
  v.items.forEach((item, i) => {
    const cell = el('div', 'qitem')
    cell.appendChild(renderValue(item))
    const tag = i === 0 && i === v.items.length - 1 ? 'front / rear'
      : i === 0 ? 'front' : i === v.items.length - 1 && v.more === 0 ? 'rear' : ''
    cell.appendChild(el('div', 'qtag', tag))
    row.appendChild(cell)
  })
  if (v.more > 0) row.appendChild(el('div', 'qitem more', '+' + v.more + ' more'))
  box.appendChild(row)
  return box
}

// A node with a "next" field is drawn as a linked list: [data | o] -> [data | o] -> None
function nextFieldIndex(v) {
  return v.fields.findIndex(([n]) => /^(next|nxt|link)$/i.test(n))
}
function isLinkedNode(v) {
  return v.t === 'obj' && nextFieldIndex(v) >= 0
}
function isPointerField(node, name, val) {
  return (val.t === 'obj' && val.cls === node.cls) || /^(next|nxt|link|prev|previous)$/i.test(name)
}

function renderLinked(v) {
  const wrap = el('div', 'll')
  wrap.appendChild(el('div', 'kind', v.cls + ' - linked list'))
  const row = el('div', 'llrow')
  let node = v
  let count = 0
  let finished = false
  while (!finished && count++ < 40) {
    const ni = nextFieldIndex(node)
    const box = el('div', 'llnode')
    const data = el('div', 'lldata')
    node.fields.forEach(([name, val]) => {
      if (isPointerField(node, name, val)) return
      const f = el('div', 'llfield')
      f.appendChild(el('div', 'llname', name))
      f.appendChild(renderValue(val))
      data.appendChild(f)
    })
    box.appendChild(data)
    box.appendChild(el('div', 'llptr'))
    row.appendChild(box)
    row.appendChild(el('div', 'llarrow'))

    const nx = node.fields[ni][1]
    if (nx.t === 'obj' && nx.cls === v.cls && isLinkedNode(nx)) {
      node = nx
    } else {
      if (nx.t === 'none') row.appendChild(el('div', 'llend', 'None'))
      else if (nx.t === 'ref') row.appendChild(el('div', 'llend', nx.v === 'cycle' ? '(cycle)' : '...'))
      else row.appendChild(renderValue(nx))
      finished = true
    }
  }
  if (!finished) row.appendChild(el('div', 'llend', '...'))
  wrap.appendChild(row)
  return wrap
}

// ---------- Binary trees ----------

// A node with both a "left" and a "right" field is drawn as a binary tree
function treeIndexes(v) {
  const li = v.fields.findIndex(([n]) => /^(left|lchild|left_child|leftchild)$/i.test(n))
  const ri = v.fields.findIndex(([n]) => /^(right|rchild|right_child|rightchild)$/i.test(n))
  return li >= 0 && ri >= 0 ? { li, ri } : null
}
function isTreeNode(v) {
  return v.t === 'obj' && treeIndexes(v) !== null
}

// The text shown inside a node: its first plain data field (key, val, data, ...)
function treeLabel(v, idx) {
  const field = v.fields.find(([, val], i) => i !== idx.li && i !== idx.ri && val.t !== 'obj') ||
    v.fields.find((f, i) => i !== idx.li && i !== idx.ri)
  if (!field) return '?'
  const val = field[1]
  return val.t === 'str' ? val.v : shortText(val)
}

// Give every node a column (in-order position) and a row (its depth)
function layoutTree(root) {
  const nodes = []
  let counter = 0
  function walk(v, depth) {
    const idx = treeIndexes(v)
    const node = { v, idx, depth, x: 0, kids: [] }
    nodes.push(node)
    const left = v.fields[idx.li][1]
    const right = v.fields[idx.ri][1]
    if (isTreeNode(left)) node.kids.push(walk(left, depth + 1))
    node.x = counter++
    if (isTreeNode(right)) node.kids.push(walk(right, depth + 1))
    return node
  }
  walk(root, 0)
  return { nodes, columns: counter }
}

function svgEl(tag, attrs) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const k in attrs) e.setAttribute(k, attrs[k])
  return e
}

function renderTree(v) {
  const { nodes, columns } = layoutTree(v)
  const DX = 44, DY = 50, R = 17, PAD = 24
  const maxDepth = Math.max(...nodes.map((n) => n.depth))
  const width = (columns - 1) * DX + PAD * 2
  const height = maxDepth * DY + PAD * 2
  const at = (n) => [PAD + n.x * DX, PAD + n.depth * DY]

  const svg = svgEl('svg', { class: 'treesvg', width: width, height: height, viewBox: '0 0 ' + width + ' ' + height })
  nodes.forEach((n) => n.kids.forEach((k) => {
    const [x1, y1] = at(n)
    const [x2, y2] = at(k)
    svg.appendChild(svgEl('line', { x1: x1, y1: y1, x2: x2, y2: y2 }))
  }))
  nodes.forEach((n) => {
    const [x, y] = at(n)
    let label = String(treeLabel(n.v, n.idx))
    if (label.length > 6) label = label.slice(0, 5) + '..'
    const g = svgEl('g', { class: 'tnode' })
    g.appendChild(svgEl('circle', { cx: x, cy: y, r: R }))
    const text = svgEl('text', { x: x, y: y, 'font-size': label.length <= 2 ? 14 : label.length <= 4 ? 11 : 9 })
    text.textContent = label
    g.appendChild(text)
    svg.appendChild(g)
  })

  const wrap = el('div', 'tree')
  wrap.appendChild(el('div', 'kind', v.cls + ' - binary tree'))
  wrap.appendChild(svg)
  return wrap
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
    const prevVal = {}
    if (pf) pf.vars.forEach(([n, v]) => { before[n] = JSON.stringify(v); prevVal[n] = v })

    if (fr.vars.length === 0) card.appendChild(el('div', 'muted', '(no variables yet)'))
    fr.vars.forEach(([name, val]) => {
      const changed = !pf || before[name] !== JSON.stringify(val)
      const row = el('div', 'var' + (changed ? ' changed' : ''))
      row.appendChild(el('div', 'vname', name))
      const value = el('div', 'vval')
      value.appendChild(renderTop(name, val, prevVal[name]))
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
  setHint(last ? trace.hint : '')  // the tip appears together with the error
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
  setHint('')
}

// ---------- Running the program ----------

function run() {
  if (state !== 'idle') return
  viewPref.clear()  // each new run starts with the automatic Array/Stack/Queue choice
  clearTrace()
  setState('running')
  output.textContent = 'Running...'
  runSource = code.value
  runStdin = stdinEl.value
  runTimer = setTimeout(() => {
    stopRun('[Stopped: the program ran for more than ' + RUN_TIMEOUT_MS / 1000 + ' seconds]')
  }, RUN_TIMEOUT_MS)
  worker.postMessage({ type: 'run', code: runSource, maxSteps: MAX_STEPS, stdin: runStdin })
}

// The worker has finished tracing: show the result
function finishRun(json) {
  clearTimeout(runTimer)
  setState('idle')

  if (code.value !== runSource || stdinEl.value !== runStdin) {
    output.textContent = '(the code changed while it was running - press Run again)'
    return
  }

  trace = JSON.parse(json)

  if (trace.steps.length === 0 || (trace.steps.length === 1 && trace.steps[0].event === 'end')) {
    output.textContent = fullOutput()
    setHint(trace.hint)
    viz.innerHTML = '<div class="viz-note">Nothing to visualize.</div>'
    trace = null
    return
  }

  slider.max = trace.steps.length - 1
  setControls(true)
  showStep(0)
  play()  // start the animation automatically
}

// ---------- Speed analysis (Big-O) ----------

// Pick a sensible input type from the name of the function's first parameter
function guessKind(param) {
  const p = param.toLowerCase()
  if (/^(s|st|str|text|word|string|sentence|txt|name)$/.test(p)) return 'string'
  if (/^(arr|array|nums|lst|list|items|data|a|numbers|values|seq|xs|l|elements|lis|alist)$/.test(p)) return 'list'
  return 'int'
}

function openSpeed() {
  if (state !== 'idle') return
  sp.result.hidden = true
  sp.result.innerHTML = ''
  sp.form.hidden = true
  sp.status.hidden = true
  sp.msg.hidden = false
  sp.msg.textContent = 'Looking for functions in your code...'
  speedDlg.showModal()
  worker.postMessage({ type: 'functions', code: code.value })
}

// The worker told us which functions can be analysed
function showFunctions(r) {
  if (!r.ok) { sp.msg.textContent = r.message; return }
  speedFunctions = r.functions.filter((f) => f.usable)
  if (speedFunctions.length === 0) {
    sp.msg.textContent = 'There is no function to analyse yet. Write a function that takes one or two ' +
      'inputs, for example  def bubble_sort(nums):  - or pick one of the "Big-O" examples.'
    return
  }
  sp.msg.hidden = true
  sp.func.innerHTML = ''
  speedFunctions.forEach((f, i) => {
    const o = document.createElement('option')
    o.value = String(i)
    o.textContent = f.name + '(' + f.params.slice(0, f.required).join(', ') + ')'
    sp.func.appendChild(o)
  })
  sp.form.hidden = false
  applyDefaults()
}

// Choose the most likely input types for the selected function
function applyDefaults() {
  const f = speedFunctions[Number(sp.func.value)]
  sp.kind.value = /binary|bsearch|bisect/i.test(f.name) ? 'sorted' : guessKind(f.params[0])
  const two = f.required === 2
  sp.extraWrap.hidden = !two
  if (two) {
    sp.extra.value = /^(target|key|x|value|val|item|find|search|needle|elem|element)$/i.test(f.params[1]) ? 'missing' : 'n'
  }
}

function startAnalysis() {
  if (state !== 'idle') return
  const f = speedFunctions[Number(sp.func.value)]
  const two = f.required === 2
  analysisPending = true
  setState('running')
  sp.go.disabled = true
  sp.result.hidden = true
  sp.status.hidden = false
  sp.status.textContent = 'Measuring ' + f.name + ' with bigger and bigger inputs... (a few seconds)'
  runTimer = setTimeout(() => stopRun('[The speed analysis was stopped: it took too long]'), 30000)
  worker.postMessage({
    type: 'analyze', code: code.value, name: f.name, kind: sp.kind.value,
    extra: two ? sp.extra.value : null, needsTwo: two,
  })
}

// Big numbers in words people can read
function fmtBig(x) {
  if (x >= 1e15) return x.toExponential(1).replace('e+', ' x 10^')
  return Math.round(x).toLocaleString('en-US')
}
function fmtShort(v) {
  if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M'
  if (v >= 1e3) return (v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + 'k'
  return String(Math.round(v))
}

const GROWTH_TEXT = {
  '1': 'The work stays the same however big the input gets.',
  log: 'Doubling the input adds only a tiny bit of extra work.',
  sqrt: 'Making the input 4 times bigger only doubles the work.',
  n: 'Doubling the input roughly doubles the work.',
  nlogn: 'Doubling the input makes the work a little more than double.',
  n2: 'Doubling the input makes the work about 4 times bigger.',
  n3: 'Doubling the input makes the work about 8 times bigger.',
  steep: 'The work shoots up extremely fast as the input grows.',
  exp: 'Every extra +1 on n multiplies the work. It becomes impossible even for modest inputs.',
}

// A line chart: measured steps (solid) and the fitted curve (dashed)
function drawChart(points, fit) {
  const W = 560, H = 240, L = 58, R = 16, T = 14, B = 40
  const maxN = Math.max(...points.map((p) => p[0]))
  const maxY = Math.max(1, ...points.map((p) => p[1]), ...fit.map((p) => p[1]))
  const sx = (n) => L + (n / maxN) * (W - L - R)
  const sy = (y) => T + (1 - y / maxY) * (H - T - B)
  const svg = svgEl('svg', { class: 'speedchart', viewBox: '0 0 ' + W + ' ' + H })

  for (let i = 0; i <= 4; i++) {
    const v = (maxY * i) / 4
    svg.appendChild(svgEl('line', { class: 'grid', x1: L, y1: sy(v), x2: W - R, y2: sy(v) }))
    const t = svgEl('text', { class: 'tick', x: L - 8, y: sy(v), 'text-anchor': 'end' })
    t.textContent = fmtShort(v)
    svg.appendChild(t)
  }
  for (let i = 0; i <= 2; i++) {
    const n = (maxN * i) / 2
    const t = svgEl('text', { class: 'tick', x: sx(n), y: H - B + 16, 'text-anchor': 'middle' })
    t.textContent = String(Math.round(n))
    svg.appendChild(t)
  }
  const xl = svgEl('text', { class: 'axis', x: (L + W - R) / 2, y: H - 6, 'text-anchor': 'middle' })
  xl.textContent = 'input size n'
  svg.appendChild(xl)
  const yl = svgEl('text', { class: 'axis', x: 14, y: (T + H - B) / 2, 'text-anchor': 'middle',
    transform: 'rotate(-90 14 ' + (T + H - B) / 2 + ')' })
  yl.textContent = 'lines run'
  svg.appendChild(yl)

  const pts = (arr) => arr.map((p) => sx(p[0]) + ',' + sy(p[1])).join(' ')
  svg.appendChild(svgEl('polyline', { class: 'fitline', points: pts(fit) }))
  svg.appendChild(svgEl('polyline', { class: 'dataline', points: pts(points) }))
  points.forEach((p) => svg.appendChild(svgEl('circle', { class: 'dot', cx: sx(p[0]), cy: sy(p[1]), r: 4 })))
  return svg
}

function showAnalysis(r) {
  sp.go.disabled = false
  sp.status.hidden = true
  const box = sp.result
  box.innerHTML = ''
  box.hidden = false

  if (!r.ok) {
    box.appendChild(el('p', 'speedmsg', r.message))
    return
  }
  const m = r.model

  // 1. the verdict
  const verdict = el('div', 'verdict')
  verdict.appendChild(el('div', 'bigo', m.label))
  const side = el('div', 'verdict-side')
  side.appendChild(el('div', 'bigo-name', m.name))
  side.appendChild(el('span', 'conf conf-' + r.confidence, r.confidence + ' confidence'))
  verdict.appendChild(side)
  box.appendChild(verdict)

  let sentence = GROWTH_TEXT[m.id] || ''
  if (m.id === 'exp' && m.base) sentence += ' Here the work grows about x' + m.base.toFixed(1) + ' for every extra +1 on n.'
  box.appendChild(el('p', 'growth', sentence))

  const kindText = sp.kind.selectedOptions[0].textContent
  const f = speedFunctions[Number(sp.func.value)]
  box.appendChild(el('p', 'measured', 'Measured ' + f.name + ' with ' + kindText +
    (f.required === 2 ? ', and ' + sp.extra.selectedOptions[0].textContent : '') + '.'))

  // 2. a real measurement of doubling
  if (r.doubling.length > 0) {
    const d = r.doubling[r.doubling.length - 1]
    box.appendChild(el('p', 'fact', 'Real measurement: when n went from ' + d.from + ' to ' + d.to +
      ', the work went from ' + fmtBig(d.a) + ' to ' + fmtBig(d.b) + ' lines (x' + d.ratio.toFixed(1) + ').'))
  }

  // 3. the chart
  box.appendChild(drawChart(r.points, r.fit))
  const legend = el('div', 'legend')
  legend.appendChild(el('span', 'lg-data', 'measured'))
  legend.appendChild(el('span', 'lg-fit', m.label + ' curve'))
  box.appendChild(legend)

  // 4. what it means for big inputs
  const fc = r.forecast.map((x) => 'n = ' + x[0].toLocaleString('en-US') + ' needs about ' + fmtBig(x[1]) + ' lines')
  box.appendChild(el('p', 'forecast', 'Looking ahead: ' + fc.join('; ') + '.'))

  // 5. warnings
  if (r.confidence === 'low') {
    box.appendChild(el('p', 'warn', 'Low confidence: the counts do not follow one smooth pattern. The function may ' +
      'behave differently for special values (for example prime numbers), so treat this as a rough guess.'))
  }
  if (r.note) box.appendChild(el('p', 'note', r.note))
  box.appendChild(el('p', 'note', 'How it works: your function is run with inputs of growing size n and the lines of ' +
    'your own code that run are counted. Built-in functions such as sorted() or sum() count as one line, so they ' +
    'can look faster than they really are.'))

  // 6. the raw numbers
  const table = el('div', 'speedtable')
  r.points.forEach((p) => {
    const cell = el('div', 'cellrow')
    cell.appendChild(el('span', 'cn', 'n=' + p[0]))
    cell.appendChild(el('span', 'cs', fmtBig(p[1])))
    table.appendChild(cell)
  })
  box.appendChild(table)
}

// ---------- Events ----------

runBtn.addEventListener('click', run)
analyzeBtn.addEventListener('click', openSpeed)
sp.func.addEventListener('change', applyDefaults)
sp.go.addEventListener('click', startAnalysis)
sp.close.addEventListener('click', () => speedDlg.close())
// Closing the window while it is measuring cancels the measuring
speedDlg.addEventListener('close', () => {
  if (analysisPending) {
    analysisPending = false
    stopRun('[The speed analysis was cancelled]')
  }
})
stopBtn.addEventListener('click', () => stopRun('[Stopped by you]'))

// Fill the Examples menu and load the chosen program into the editor
EXAMPLES.forEach((ex, i) => {
  const option = document.createElement('option')
  option.value = String(i)
  option.textContent = ex.name
  examplesSel.appendChild(option)
})
examplesSel.addEventListener('change', () => {
  const ex = EXAMPLES[Number(examplesSel.value)]
  examplesSel.value = ''
  if (!ex) return
  code.value = ex.code
  stdinEl.value = ex.stdin || ''
  code.scrollTop = 0
  updateGutter()
  updatePos()
  updateInputVisibility()
  clearTrace()
  if (state === 'idle') output.textContent = 'Example loaded. Press Run (F5).'
  code.focus()
})

prevBtn.addEventListener('click', () => { stopPlay(); showStep(stepIdx - 1) })
nextBtn.addEventListener('click', () => { stopPlay(); showStep(stepIdx + 1) })
playBtn.addEventListener('click', () => { timer ? stopPlay() : play() })
slider.addEventListener('input', () => { stopPlay(); showStep(Number(slider.value)) })

code.addEventListener('input', () => {
  updateGutter()
  updatePos()
  updateInputVisibility()
  if (trace) clearTrace()  // the old trace no longer matches the code
})

// Editing the Input box also makes the old trace out of date; F5 runs from here too
stdinEl.addEventListener('input', () => { if (trace) clearTrace() })
stdinEl.addEventListener('keydown', (e) => {
  if (e.key === 'F5' || (e.ctrlKey && e.key === 'Enter')) {
    e.preventDefault()
    run()
  }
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
updateInputVisibility()
startWorker()