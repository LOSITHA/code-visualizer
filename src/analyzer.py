# analyzer.py - measures how the work done by a function grows with its input size,
# then guesses its Big-O (time complexity).
import ast
import json
import math
import random
import sys

FILENAME = "untitled.py"   # same name the tracer uses, so only the student's lines are counted
SIZES = [4, 6, 8, 11, 16, 23, 32, 45, 64, 91, 128, 181, 256, 362, 512, 724, 1024]
STEP_CAP = 150000          # one measurement may run at most this many lines of code


class TooBig(Exception):
    """A measurement ran more lines than STEP_CAP."""


class AnalysisError(Exception):
    """Something the student can fix (shown to them in plain words)."""


class _Silent:
    """Swallows anything the analysed function prints."""
    def write(self, s):
        return len(s)

    def flush(self):
        pass


# ------------------------------------------------------------------
# Finding the functions in the student's code
# ------------------------------------------------------------------

def list_functions(source):
    """Top-level functions we can analyse: [{name, params, required}]."""
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return json.dumps({"ok": False, "message": "Fix the syntax error in your code first."})
    found = []
    for node in tree.body:
        if isinstance(node, ast.FunctionDef):
            a = node.args
            params = [p.arg for p in a.posonlyargs + a.args]
            required = len(params) - len(a.defaults)
            kwonly_required = sum(1 for d in a.kw_defaults if d is None)
            usable = 1 <= required <= 2 and kwonly_required == 0
            found.append({"name": node.name, "params": params,
                          "required": required, "usable": usable})
    return json.dumps({"ok": True, "functions": found})


def _definitions_only(source):
    """Compile only the definitions (def, class, import, simple constants) of the program,
    so other lines such as print(...) calls do not run during the analysis."""
    tree = ast.parse(source)
    keep = []
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.ClassDef, ast.Import, ast.ImportFrom)):
            keep.append(node)
        elif isinstance(node, (ast.Assign, ast.AnnAssign)):
            if not any(isinstance(x, ast.Call) for x in ast.walk(node)):
                keep.append(node)
    module = ast.Module(body=keep, type_ignores=[])
    ast.fix_missing_locations(module)
    return compile(module, FILENAME, "exec")


# ------------------------------------------------------------------
# Building inputs and counting steps
# ------------------------------------------------------------------

def _build(kind, n):
    if kind == "int":
        return n
    if kind == "list":
        return random.Random(7).sample(range(10 * n), n)
    if kind == "sorted":
        return list(range(n))
    if kind == "reversed":
        return list(range(n, 0, -1))
    if kind == "string":
        return "".join(chr(97 + i % 26) for i in range(n))
    raise AnalysisError("Unknown input type.")


def _second(extra, first, n):
    if extra == "missing":
        return -1
    if extra == "last":
        try:
            return first[-1]
        except Exception:
            return n
    return n


def _measure(code, name, kind, extra, needs_two, n):
    """Run the function once with an input of size n and count the lines that ran."""
    ns = {"__name__": "__main__", "input": lambda *a: "0"}
    exec(code, ns)  # re-run the definitions so every measurement starts fresh
    func = ns.get(name)
    if not callable(func):
        raise AnalysisError("Could not find a function called %s." % name)
    first = _build(kind, n)
    args = [first, _second(extra, first, n)] if needs_two else [first]

    count = [0]

    def tracer(frame, event, arg):
        if frame.f_code.co_filename != FILENAME:
            return None
        if event == "line":
            count[0] += 1
            if count[0] > STEP_CAP:
                raise TooBig()
        return tracer

    old_out = sys.stdout
    sys.stdout = _Silent()
    sys.settrace(tracer)
    try:
        func(*args)
    except (TooBig, RecursionError):
        raise
    except Exception as e:
        raise AnalysisError("The function raised %s: %s - try a different input type."
                            % (type(e).__name__, e))
    finally:
        sys.settrace(None)
        sys.stdout = old_out
    return count[0]


# ------------------------------------------------------------------
# Guessing the growth rate
# ------------------------------------------------------------------

MODELS = [  # simplest first
    ("1",      "O(1)",      "constant",     lambda n: 1.0),
    ("log",    "O(log n)",  "logarithmic",  lambda n: math.log2(n)),
    ("sqrt",   "O(\u221an)", "square-root", lambda n: math.sqrt(n)),
    ("n",      "O(n)",      "linear",       lambda n: float(n)),
    ("nlogn",  "O(n log n)", "linearithmic", lambda n: n * math.log2(n)),
    ("n2",     "O(n\u00b2)", "quadratic",   lambda n: float(n) ** 2),
    ("n3",     "O(n\u00b3)", "cubic",       lambda n: float(n) ** 3),
]


def _fit_model(f, ns, ys):
    """Best  y = a*f(n) + b  (a >= 0), judged by relative error. Returns (a, b, error)."""
    xs = [f(n) for n in ns]
    w = [1.0 / (y * y) for y in ys]
    sw = sum(w)
    sx = sum(wi * x for wi, x in zip(w, xs))
    sy = sum(wi * y for wi, y in zip(w, ys))
    sxx = sum(wi * x * x for wi, x in zip(w, xs))
    sxy = sum(wi * x * y for wi, x, y in zip(w, xs, ys))
    det = sw * sxx - sx * sx
    if abs(det) < 1e-12:
        a, b = 0.0, sy / sw
    else:
        a = (sw * sxy - sx * sy) / det
        b = (sy - a * sx) / sw
    if a < 0:
        a, b = 0.0, sy / sw
    err = math.sqrt(sum(((y - (a * x + b)) / y) ** 2 for x, y in zip(xs, ys)) / len(ys))
    return a, b, err


def _fit_exponential(ns, ys):
    """y = c * r^n, fitted on ln(y). Returns (c, r, error)."""
    ls = [math.log(y) for y in ys]
    m = len(ns)
    mx = sum(ns) / m
    my = sum(ls) / m
    sxx = sum((x - mx) ** 2 for x in ns)
    if sxx == 0:
        return 1.0, 1.0, 9.9
    k = sum((x - mx) * (l - my) for x, l in zip(ns, ls)) / sxx
    c = math.exp(my - k * mx)
    r = math.exp(k)
    err = math.sqrt(sum(((y - c * r ** x) / y) ** 2 for x, y in zip(ns, ys)) / m)
    return c, r, err


def _tail_exponent(ns, ys):
    """How steeply the last few points rise: y grows like n^p. Returns p."""
    k = min(4, len(ns))
    xs = [math.log(n) for n in ns[-k:]]
    ls = [math.log(y) for y in ys[-k:]]
    mx = sum(xs) / k
    my = sum(ls) / k
    den = sum((x - mx) ** 2 for x in xs)
    return sum((x - mx) * (l - my) for x, l in zip(xs, ls)) / den if den else 0.0


def classify(points):
    """points = [(n, steps)]. Returns a dict describing the best model."""
    ns = [p[0] for p in points]
    ys = [float(max(p[1], 1)) for p in points]
    fits = []
    for mid, label, name, f in MODELS:
        a, b, err = _fit_model(f, ns, ys)
        fits.append((mid, label, name, f, a, b, err))
    best = min(f[6] for f in fits)
    limit = max(best * 1.6, best + 0.02)
    chosen = next(f for f in fits if f[6] <= limit)   # simplest model that fits nearly as well

    # exponential growth: the polynomial fits are poor and "constant factor per +1 of n" fits well
    c, r, eerr = _fit_exponential(ns, ys)
    growth = ys[-1] / ys[0]
    if best > 0.08 and eerr < best * 0.6 and r > 1.12 and growth > 40:
        return {"id": "exp", "label": "O(2\u207f)", "name": "exponential", "base": r,
                "curve": lambda n: c * r ** n, "a": c, "b": 0.0, "err": eerr, "poly_err": best}
    mid, label, name, f, a, b, err = chosen
    p = _tail_exponent(ns, ys)
    if mid == "n3" and p > 3.4:
        c = ys[-1] / ns[-1] ** p
        return {"id": "steep", "label": "O(n\u2074) or worse", "name": "very steep polynomial",
                "power": p, "curve": lambda n: c * n ** p, "a": c, "b": 0.0, "err": err,
                "poly_err": best}
    return {"id": mid, "label": label, "name": name,
            "curve": (lambda n, f=f, a=a, b=b: a * f(n) + b), "a": a, "b": b, "err": err,
            "poly_err": best}


# ------------------------------------------------------------------
# The public entry point
# ------------------------------------------------------------------

def analyze(source, name, kind, extra, needs_two):
    try:
        code = _definitions_only(source)
    except SyntaxError:
        return json.dumps({"ok": False, "message": "Fix the syntax error in your code first."})
    points = []
    note = ""
    try:
        for n in SIZES:
            try:
                steps = _measure(code, name, kind, extra, needs_two, n)
            except TooBig:
                note = ("Stopped at n = %d: one run needed more than %d lines, so larger sizes "
                        "were skipped." % (n, STEP_CAP))
                break
            except RecursionError:
                note = ("Stopped at n = %d: Python's recursion limit was reached." % n)
                break
            points.append((n, steps))
    except AnalysisError as e:
        return json.dumps({"ok": False, "message": str(e)})

    if len(points) < 4:
        return json.dumps({"ok": False, "points": points,
                           "message": "This function does too much work (or hits Python's limits) "
                                      "even for tiny inputs, so there is not enough data to judge it."})

    m = classify(points)
    curve = m["curve"]
    fit = [[n, curve(n)] for n, _ in points]

    # "when n doubles ..." using sizes that really are exact doubles of each other
    by_n = dict(points)
    doubling = []
    for n in sorted(by_n):
        if 2 * n in by_n and by_n[n] > 0:
            doubling.append({"from": n, "to": 2 * n, "a": by_n[n], "b": by_n[2 * n],
                             "ratio": by_n[2 * n] / by_n[n]})

    if m["id"] == "exp":
        forecast = [[n, curve(n)] for n in (30, 50)]
    else:
        forecast = [[n, max(curve(n), 1.0)] for n in (1000, 1000000)]

    err = m["err"]
    confidence = "high" if err <= 0.10 else "medium" if err <= 0.20 else "low"

    return json.dumps({"ok": True, "points": points, "fit": fit, "doubling": doubling,
                       "forecast": forecast, "note": note, "confidence": confidence,
                       "model": {"id": m["id"], "label": m["label"], "name": m["name"],
                                 "base": m.get("base"), "power": m.get("power")}})