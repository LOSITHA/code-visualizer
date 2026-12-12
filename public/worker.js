// worker.js - runs Python in the background so the page never freezes.
// The page sends it messages; it answers with messages (it never touches the page directly).
// It is a "module" worker because this Pyodide version only loads that way.
import { loadPyodide } from 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs'

let pyodide = null
let analyzer = null  // the Big-O analyzer lives in its own Python namespace

self.onmessage = async (event) => {
  const msg = event.data

  if (msg.type === 'init') {
    // Load Python, then define run_traced() (tracer.py) and the Big-O analyzer (analyzer.py)
    try {
      pyodide = await loadPyodide()
      pyodide.runPython(msg.tracer)
      analyzer = pyodide.globals.get('dict')()
      pyodide.runPython(msg.analyzer, { globals: analyzer })
      const version = pyodide.runPython('import sys; sys.version.split()[0]')
      self.postMessage({ type: 'ready', version: version })
    } catch (err) {
      self.postMessage({ type: 'error', phase: 'init', message: String(err) })
    }
  } else if (msg.type === 'run') {
    // Trace the student's program and send back the recorded steps (as JSON text)
    try {
      const result = pyodide.globals.get('run_traced')(msg.code, msg.maxSteps, msg.stdin || '')
      self.postMessage({ type: 'result', result: result })
    } catch (err) {
      self.postMessage({ type: 'error', phase: 'run', message: String(err) })
    }
  } else if (msg.type === 'functions') {
    // Which functions in the code can the Big-O analyzer test?
    try {
      const result = analyzer.get('list_functions')(msg.code)
      self.postMessage({ type: 'functions', result: result })
    } catch (err) {
      self.postMessage({ type: 'error', phase: 'functions', message: String(err) })
    }
  } else if (msg.type === 'analyze') {
    // Measure how the work of one function grows with the size of its input
    try {
      const result = analyzer.get('analyze')(msg.code, msg.name, msg.kind, msg.extra, msg.needsTwo)
      self.postMessage({ type: 'analysis', result: result })
    } catch (err) {
      self.postMessage({ type: 'error', phase: 'analyze', message: String(err) })
    }
  }
}