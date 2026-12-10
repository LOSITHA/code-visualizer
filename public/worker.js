// worker.js - runs Python in the background so the page never freezes.
// The page sends it messages; it answers with messages (it never touches the page directly).
// It is a "module" worker because this Pyodide version only loads that way.
import { loadPyodide } from 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs'

let pyodide = null

self.onmessage = async (event) => {
  const msg = event.data

  if (msg.type === 'init') {
    // Load Python and define run_traced() from tracer.py
    try {
      pyodide = await loadPyodide()
      pyodide.runPython(msg.tracer)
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
  }
}