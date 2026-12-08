import './style.css'

const runBtn = document.getElementById('run')
const output = document.getElementById('output')
const viz = document.getElementById('viz')

// Placeholder: draws a stack of numbers so we know the panel works.
// In Phase 2 this will be fed by real code execution.
function drawStack(items) {
  viz.innerHTML = ''
  const stack = document.createElement('div')
  stack.className = 'stack'
  items.slice().reverse().forEach((value) => {
    const cell = document.createElement('div')
    cell.className = 'cell'
    cell.textContent = value
    stack.appendChild(cell)
  })
  viz.appendChild(stack)
}

runBtn.addEventListener('click', () => {
  output.textContent = 'Skeleton works! Real execution arrives in Phase 2.'
  drawStack([10, 20, 30])
})