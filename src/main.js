import './style.css'

const code = document.getElementById('code')
const gutter = document.getElementById('gutter')
const pos = document.getElementById('pos')
const runBtn = document.getElementById('run')
const output = document.getElementById('output')
const viz = document.getElementById('viz')

// Line numbers on the left of the editor
function updateGutter() {
  const lines = code.value.split('\n').length
  let text = ''
  for (let i = 1; i <= lines; i++) text += i + '\n'
  gutter.textContent = text
  gutter.scrollTop = code.scrollTop
}

// "Ln 3, Col 7" in the status bar
function updatePos() {
  const before = code.value.slice(0, code.selectionStart).split('\n')
  pos.textContent = 'Ln ' + before.length + ', Col ' + before[before.length - 1].length
}

// Placeholder: draws a stack of numbers so we know the panel works.
// In later phases this will be fed by real code execution.
function drawStack(items) {
  viz.innerHTML = ''
  const wrap = document.createElement('div')
  wrap.className = 'stack'
  items.slice().reverse().forEach((value, i) => {
    const cell = document.createElement('div')
    cell.className = 'cell'
    cell.style.animationDelay = (items.length - 1 - i) * 0.1 + 's'
    cell.textContent = value
    if (i === 0) {
      const tag = document.createElement('span')
      tag.className = 'tag'
      tag.textContent = '<- top'
      cell.appendChild(tag)
    }
    wrap.appendChild(cell)
  })
  viz.appendChild(wrap)
}

function run() {
  output.textContent = '>>> Running untitled.py\nSkeleton works! Real execution arrives in Phase 2.'
  drawStack([10, 20, 30])
}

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