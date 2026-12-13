# Code Visualizer

**Paste Python code, press Run, and watch how it works, one line at a time.**

**Live demo: https://code-visualizer-sand.vercel.app/**

Code Visualizer is a web app I built to help beginners understand what their code is really doing. You write or paste a Python program, press Run, and the app replays it step by step. You can see which line is running, what every variable holds, and how stacks, queues, linked lists and trees change. It can also measure how fast a function is and tell you its Big-O.

You do not need to install anything or create an account. Everything runs inside your own browser tab.

## What you can do with it

- **Watch your code run step by step.** The current line is highlighted. I added Prev, Next and Play buttons, a slider, and three speeds. The Output panel fills in as the program prints.
- **See every variable.** Each variable is shown as a box, and a value flashes when it changes. Every function call gets its own frame, so recursion shows one frame for each call.
- **See data structures as pictures.** Lists, tuples, sets and dictionaries are drawn as boxes. A stack, a queue, a linked list and a binary tree each get their own drawing. Stacks and queues also show badges like "push 30" or "dequeue 1".
- **Get help when something breaks.** If your program crashes, a Hint box explains the error in simple words. It uses your own variables, for example: "scores has 3 items (valid indexes 0 to 2)". It covers about 25 common mistakes.
- **Find out the Big-O of a function.** Press "Analyze speed (Big-O)". The app runs your function with bigger and bigger inputs, counts how many lines run, and tells you if it is O(1), O(log n), O(n), O(n log n), O(n^2), O(n^3) or exponential. It shows a chart, how sure it is, and a forecast for very large inputs.
- **Use input().** If your program asks for input, a box appears under the editor. Type the values there, one per line.
- **Start from an example.** The Examples menu has 16 ready programs: stack, queue, linked list, binary search tree, recursion, sorting, searching, input, an error, and four Big-O demos.
- **Stay safe.** There is a Stop button, a limit of 2000 steps and a limit of 10 seconds, so a program that never ends cannot freeze the page.

## How I built it

```
  Browser tab
  +-------------------------+         messages          +---------------------------+
  |  Page (main.js)         |  <---------------------> |  Web Worker (worker.js)   |
  |  editor, controls,      |                          |  Pyodide = Python in WASM |
  |  drawing, charts        |                          |   - tracer.py   (steps)   |
  +-------------------------+                          |   - analyzer.py (Big-O)   |
                                                       +---------------------------+
```

1. **Python runs in the browser.** I used [Pyodide](https://pyodide.org), which is the real Python interpreter compiled to WebAssembly. Because of this, my app needs no server. Hosting is free, and nobody's code can ever run on someone else's computer.
2. **A background thread keeps the page smooth.** I run Python inside a Web Worker. The page and the worker only send messages to each other. This is what makes the Stop button and the time limit possible.
3. **Tracing.** In `tracer.py` I used Python's `sys.settrace` hook, which is called before every line runs. At each step I save the line number, the function calls, every variable (turned into plain JSON data) and the text printed so far.
4. **Replay.** The page gets the full recording and plays it back. Because the program is recorded first, you can go backwards, drag the slider, or change the speed.
5. **Drawing.** `main.js` turns every saved value into a picture. An object with a `next` field is drawn as a linked list. An object with `left` and `right` fields is drawn as a tree, using SVG. A list named `stack` or `queue` is drawn as a stack or a queue.
6. **Big-O analysis.** `analyzer.py` runs your function with sizes 4, 6, 8, 11, 16 and so on, up to 1024. It counts the lines that run, using the same trace hook. Then it compares the counts with several growth curves and picks the simplest curve that fits almost as well as the best one. It checks for exponential growth separately. It also gives a confidence level that says how well the curve fits.
7. **Error hints.** When the program raises an error, `tracer.py` looks at the variables on the line that failed and writes a short tip.

## Project structure

```
code-visualizer/
  index.html          the page layout and the Big-O window
  package.json        project settings (Vite)
  public/
    worker.js         background thread: loads Python, runs the tracer and analyzer
  src/
    main.js           the whole user interface: editor, replay controls, drawings, windows
    style.css         the look (plum, lavender, sage and cream colors)
    tracer.py         line-by-line tracing, input(), error hints
    analyzer.py       Big-O measuring and curve fitting
    examples.js       the programs in the Examples menu
```

## Run it on your computer

You need [Node.js](https://nodejs.org) (the LTS version) and an internet connection. Python (about 10 MB) is downloaded the first time, and then your browser keeps it.

```powershell
git clone https://github.com/LOSITHA/code-visualizer.git
cd code-visualizer
npm install
npm run dev
```

Open the address it prints, usually http://localhost:5173.

To make the final optimized version:

```powershell
npm run build
npm run preview
```

## Deployment

The app is just static files. I put it online with [Vercel](https://vercel.com). It is connected to this GitHub repository, so every time I push code to the `main` branch, Vercel builds the app again and publishes it. Other static hosts such as Netlify or GitHub Pages work the same way: use `npm run build` as the build command and `dist` as the output folder.

## Limits

I want to be honest about what it cannot do yet:

- **Python only.** It does not support C.
- **Input is entered before running.** The program reads values from the Input box. It cannot stop and wait for you to type while it runs.
- **Step limit.** A program is stopped after 2000 lines have run or after 10 seconds, with a message.
- **Only the Python standard library.** Packages like numpy and pandas are not available.
- **The Big-O tool counts lines of your own code.** Built-in functions like `sorted()` or `sum()` count as one line, so they can look faster than they really are. It tests one kind of input at a time (random list, sorted list, reversed list, number or string), and only functions with one or two inputs. If the counts do not follow a smooth pattern, for example in `is_prime`, it shows "low confidence" instead of pretending to be sure.
- **Names matter for the pictures.** A linked list needs a field named `next`, `nxt` or `link`. A tree needs fields named `left` and `right` (or `lchild` and `rchild`). A list is drawn as a stack or queue when its name contains `stack` or `queue`, or when you click the Array / Stack / Queue buttons.
- **The first visit needs internet.** The Python runtime is downloaded from a public CDN (jsDelivr) and cached afterwards.

## Ideas for the future

- Support for C
- Hosting the Python runtime myself, so the app also works on networks that block the CDN
- A "predict the next step" quiz mode
- Graph drawings with breadth-first and depth-first search animation
- Dynamic programming tables drawn as grids

## Built with

[Pyodide](https://pyodide.org) (Python in WebAssembly), [Vite](https://vite.dev) (build tool), plain JavaScript, HTML and CSS, and inline SVG for the charts and trees. The idea of stepping through code was inspired by [Python Tutor](https://pythontutor.com). What I added is Big-O measuring, plain-English error hints, and running everything in the browser with no server.

Built by Lositha.