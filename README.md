\# Code Visualizer



\*\*Paste Python code, press Run, and watch how it works - one line at a time.\*\*



Code Visualizer is a teaching tool that runs real Python in your browser and shows what the program does at every step: which line is running, what every variable holds, how the call stack grows during recursion, and how stacks, queues, linked lists and binary trees change. It can also measure how fast a function grows with its input and tell you its Big-O (time complexity).



\*\*Live demo:\*\* YOUR-LIVE-LINK-HERE



No installation and no account are needed. Everything runs inside your own browser tab.



\## What it does



| Feature | What you see |

|---|---|

| \*\*Step-by-step replay\*\* | The current line is highlighted in the editor. Use Prev / Next / Play, a slider, and three speeds. The Output panel fills in as the program prints. |

| \*\*Variables and call stack\*\* | Every variable is drawn as a box. Changed values flash. Each function call gets its own frame, so recursion shows one frame per call. |

| \*\*Data-structure views\*\* | Lists, tuples, sets and dictionaries; \*\*stacks\*\* (with push / pop badges), \*\*queues\*\* (front and rear), \*\*linked lists\*\* (nodes and arrows) and \*\*binary trees\*\* (circles and lines). |

| \*\*Friendly error hints\*\* | When a program fails, a Hint box explains the error in plain English and uses your real variables (for example, "scores has 3 items, valid indexes 0 to 2"). About 25 common mistakes are covered. |

| \*\*Big-O analyzer\*\* | Runs a function with growing inputs, counts the lines that execute, and reports `O(1)`, `O(log n)`, `O(n)`, `O(n log n)`, `O(n^2)`, `O(n^3)` or exponential growth, with a chart, a confidence level and a forecast for large inputs. |

| \*\*Input box\*\* | Programs that call `input()` read their values from a box under the editor, and the prompts and answers appear in the Output like a real console. |

| \*\*Examples menu\*\* | 16 ready-made programs: stack, queue, linked list, binary search tree, recursion, sorting, searching, input, an error, and four Big-O demos. |

| \*\*Safe by design\*\* | Code runs in a background thread with a Stop button, a 2000-step limit and a 10-second time limit, so a runaway loop can never freeze the page. |



\## How it works



```

&#x20; Browser tab

&#x20; +-------------------------+         messages          +---------------------------+

&#x20; |  Page (main.js)         |  <---------------------> |  Web Worker (worker.js)   |

&#x20; |  editor, controls,      |                          |  Pyodide = Python in WASM |

&#x20; |  drawing, charts        |                          |   - tracer.py   (steps)   |

&#x20; +-------------------------+                          |   - analyzer.py (Big-O)   |

&#x20;                                                      +---------------------------+

```



1\. \*\*Python runs in the browser.\*\* \[Pyodide](https://pyodide.org) is the real CPython interpreter compiled to WebAssembly. There is no server, so hosting is free and a stranger's code can never touch anyone's machine.

2\. \*\*A background thread keeps the page responsive.\*\* Python runs inside a Web Worker. The page and the worker only talk by messages, which is what makes the Stop button and the time limit possible.

3\. \*\*Tracing.\*\* `tracer.py` uses Python's `sys.settrace` hook, which is called before every line. At each step it records the line number, the call stack, every variable (converted to plain JSON data) and how much output has been printed so far.

4\. \*\*Replay.\*\* The page receives the whole recording and replays it. Because it is recorded first, you can step backwards, drag the slider, or change the speed.

5\. \*\*Drawing.\*\* `main.js` turns each recorded value into a picture. An object with a `next` field becomes a linked list, one with `left` and `right` fields becomes a tree (laid out in order, then drawn as SVG), and a list called `stack` or `queue` is drawn as one.

6\. \*\*Big-O analysis.\*\* `analyzer.py` runs your function with input sizes 4, 6, 8, 11, 16 ... up to 1024, counting executed lines with the same trace hook. It fits several growth curves to the counts, chooses the simplest one that fits nearly as well as the best, and checks separately for exponential growth. A confidence level says how well the curve fits.

7\. \*\*Hints.\*\* When an exception is raised, `tracer.py` inspects the variables of the line that failed and writes a plain-English tip.



\## Project structure



```

code-visualizer/

&#x20; index.html          the page layout and the Big-O dialog

&#x20; package.json        project settings (Vite)

&#x20; public/

&#x20;   worker.js         background thread: loads Python, runs the tracer and analyzer

&#x20; src/

&#x20;   main.js           the whole user interface: editor, replay controls, drawing, dialogs

&#x20;   style.css         the look (plum, lavender, sage and cream palette)

&#x20;   tracer.py         line-by-line tracing, input(), error hints

&#x20;   analyzer.py       Big-O measuring and curve fitting

&#x20;   examples.js       the programs in the Examples menu

```



\## Run it on your computer



You need \[Node.js](https://nodejs.org) (the LTS version) and an internet connection (Python is downloaded once, about 10 MB, then cached by the browser).



```powershell

git clone https://github.com/LOSITHA/code-visualizer.git

cd code-visualizer

npm install

npm run dev

```



Open the address it prints (usually http://localhost:5173).



To build the optimized version that gets deployed:



```powershell

npm run build

npm run preview

```



\## Deployment



The site is plain static files. It is deployed on \[Vercel](https://vercel.com), which rebuilds and publishes it automatically every time code is pushed to the `main` branch. Any static host (Netlify, GitHub Pages) works the same way: build command `npm run build`, output folder `dist`.



\## Limits (the honest list)



\- \*\*Python only.\*\* C is not supported.

\- \*\*Input is entered up front.\*\* The program reads values from the Input box. It cannot pause and wait for typing while it runs.

\- \*\*Step limit.\*\* A traced program stops after 2000 executed lines (and after 10 seconds), so very long programs are cut off with a message.

\- \*\*Only the Python standard library.\*\* Packages such as numpy or pandas are not available.

\- \*\*The Big-O analyzer counts lines of your own code.\*\* Built-in functions such as `sorted()` or `sum()` count as one line, so they can look faster than they really are. It tests one input shape at a time (random, sorted, reversed, number or string), only for top-level functions with one or two inputs. If the counts do not follow a smooth pattern (for example `is\_prime`), it says so with a low-confidence label instead of guessing.

\- \*\*Naming matters for pictures.\*\* Linked lists need a field called `next`, `nxt` or `link`; trees need fields called `left` and `right` (or `lchild` and `rchild`); a list is drawn as a stack or queue when its variable name contains `stack` or `queue`, or you can switch the view with the Array / Stack / Queue buttons.

\- \*\*First load needs internet\*\* to fetch the Python runtime from a public CDN (jsDelivr). After that it is cached.



\## Ideas for the future



\- C support

\- Self-hosting the Python runtime so the app also works on networks that block the CDN

\- A "predict the next step" quiz mode

\- Graph drawing with breadth-first and depth-first animation

\- Dynamic-programming tables drawn as grids



\## Built with



\[Pyodide](https://pyodide.org) (Python in WebAssembly), \[Vite](https://vite.dev) (build tool), plain JavaScript, HTML and CSS, and inline SVG for the charts and trees. Inspired by the idea behind \[Python Tutor](https://pythontutor.com); this project adds Big-O measurement, plain-English error hints and in-browser execution with no server.





