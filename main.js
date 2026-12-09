import './style.css'

const code = document.getElementById('code')
const gutter = document.getElementById('gutter')
const pos = document.getElementById('pos')
const runBtn = document.getElementById('run')
const output = document.getElementById('output')
const viz = document.getElementById('viz')

let pyodide = null   // the Python runtime, filled in once it has loaded
let running = false  // true while a program is executing

// ---------- Editor helpers (line numbers, cursor position) ----------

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

// ---------- Python runtime (Pyodide) ----------

// Load Python once, when the page opens. It is downloaded from the CDN
// and cached by the browser, so later visits are much faster.
async function initPython() {
  runBtn.disabled = true
  runBtn.textContent = 'Loading...'
  output.textContent = 'Loading Python (about 10 MB, first visit only)...'
  try {
    pyodide = await loadPyodide()
    const version = pyodide.runPython('import sys; sys.version.split()[0]')
    output.textContent = 'Python ' + version + ' is ready. Press Run (F5).'
    runBtn.textContent = 'Run (F5)'
    runBtn.disabled = false
  } catch (err) {
    output.textContent = 'Could not load Python. Check your internet connection and refresh.\n\n' + err
    runBtn.textContent = 'Unavailable'
  }
}

// Pyodide errors include a few internal frames from its own files.
// Remove them so the student only sees their own code in the traceback.
function cleanTraceback(message) {
  const lines = message.split('\n')
  const kept = []
  let skipping = false
  for (const line of lines) {
    if (line.startsWith('  File ') && line.includes('_pyodide')) {
      skipping = true
      continue
    }
    if (skipping && line.startsWith('    ')) continue
    skipping = false
    kept.push(line)
  }
  return kept.join('\n').trim()
}

async function run() {
  if (!pyodide || running) return
  running = true
  runBtn.disabled = true

  let printed = ''
  // Everything the program prints (or writes to stderr) is collected here
  pyodide.setStdout({ batched: (text) => { printed += text + '\n' } })
  pyodide.setStderr({ batched: (text) => { printed += text + '\n' } })

  // A fresh namespace for every run, so variables from the last run don't leak in
  const ns = pyodide.globals.get('dict')()
  ns.set('__name__', '__main__')

  try {
    await pyodide.runPythonAsync(code.value, { globals: ns })
    output.textContent = printed || '(the program finished with no output)'
  } catch (err) {
    output.textContent = printed + cleanTraceback(String(err.message || err))
  } finally {
    ns.destroy()
    running = false
    runBtn.disabled = false
  }

  viz.innerHTML = '<div class="viz-note">Step-by-step visualization arrives in Phase 3.</div>'
}

// ---------- Events ----------

runBtn.addEventListener('click', run)

code.addEventListener('input', () => { updateGutter(); updatePos() })
code.addEventListener('scroll', () => { gutter.scrollTop = code.scrollTop })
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