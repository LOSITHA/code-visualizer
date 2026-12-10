# tracer.py - runs the student's code one line at a time and records
# what every variable looks like after each step.
import sys
import io
import json
import types
import linecache
import traceback
from collections import deque

FILENAME = "untitled.py"          # name shown in tracebacks
MAX_ITEMS = 30                    # longest list/dict we draw in full
MAX_DEPTH = 5                     # how deep we look into nested data
SKIP_NAMES = ("<listcomp>", "<dictcomp>", "<setcomp>", "<genexpr>", "<lambda>")


class StepLimit(Exception):
    """Raised on purpose when a program runs for too many steps."""


class Out:
    """Collects everything the program prints, and counts its length
    the same way JavaScript does (UTF-16 units) so we can cut it per step."""

    encoding = "utf-8"

    def __init__(self):
        self.parts = []
        self.n = 0

    def write(self, s):
        self.parts.append(s)
        self.n += len(s.encode("utf-16-le", "surrogatepass")) // 2
        return len(s)

    def flush(self):
        pass

    def isatty(self):
        return False


def snap(v, depth=0, seen=()):
    """Turn any Python value into plain data that JSON (and our drawing code) understands."""
    t = type(v)
    if v is None:
        return {"t": "none", "v": "None"}
    if t is bool:
        return {"t": "bool", "v": str(v)}
    if t is int:
        return {"t": "int", "v": str(v)}
    if t is float:
        return {"t": "float", "v": repr(v)}
    if t is str:
        return {"t": "str", "v": v if len(v) <= 60 else v[:60] + "..."}
    if isinstance(v, (types.FunctionType, types.BuiltinFunctionType,
                      types.MethodType, types.ModuleType, type)):
        return {"t": "func", "v": getattr(v, "__name__", "?")}
    if id(v) in seen:
        return {"t": "ref", "v": "cycle"}  # the structure points back at itself
    if depth >= MAX_DEPTH or len(seen) > 60:
        return {"t": "ref", "v": "..."}    # too deep to draw
    seen = seen + (id(v),)
    try:
        if isinstance(v, (list, tuple, set, frozenset, deque)):
            if isinstance(v, list):
                kind = "list"
            elif isinstance(v, tuple):
                kind = "tuple"
            elif isinstance(v, deque):
                kind = "deque"
            else:
                kind = "set"
            items = list(v)
            if kind == "set":
                try:
                    items = sorted(items)
                except Exception:
                    pass
            return {"t": kind,
                    "items": [snap(x, depth + 1, seen) for x in items[:MAX_ITEMS]],
                    "more": max(0, len(items) - MAX_ITEMS)}
        if isinstance(v, dict):
            items = list(v.items())
            return {"t": "dict",
                    "items": [[snap(k, depth + 1, seen), snap(x, depth + 1, seen)]
                              for k, x in items[:MAX_ITEMS]],
                    "more": max(0, len(items) - MAX_ITEMS)}
        if hasattr(v, "__dict__"):
            # a node pointing at another node of the same class (linked list)
            # does not count as "deeper", so long chains can be drawn
            fields = [[k, snap(x, depth if type(x) is t else depth + 1, seen)]
                      for k, x in list(vars(v).items())[:MAX_ITEMS]
                      if not k.startswith("__")]
            return {"t": "obj", "cls": t.__name__, "fields": fields}
        return {"t": "other", "v": repr(v)[:60]}
    except Exception:
        return {"t": "other", "v": "<" + t.__name__ + ">"}


def frame_vars(frame):
    """The variables of one frame (hides modules, functions and classes)."""
    out = []
    for name, value in list(frame.f_locals.items()):
        if name.startswith("__"):
            continue
        if isinstance(value, (types.ModuleType, types.FunctionType, type)):
            continue
        out.append([name, snap(value)])
    return out


def run_traced(source, max_steps=2000, stdin_text=""):
    """Run `source` and return JSON: every step, the printed output and any error.
    stdin_text is what the student typed in the Input box (one value per line)."""
    steps = []
    out = Out()
    stdin = io.StringIO(stdin_text or "")

    def fake_input(prompt=""):
        """Stands in for input(): reads the next line of the Input box."""
        sys.stdout.write(str(prompt))
        line = stdin.readline()
        if line == "":
            raise EOFError("the program asked for more input than the Input box "
                           "contains - add another line to it")
        value = line[:-1] if line.endswith("\n") else line
        if value.endswith("\r"):
            value = value[:-1]
        sys.stdout.write(value + "\n")  # show what was "typed", like a real console
        return value

    linecache.cache[FILENAME] = (len(source), None, source.splitlines(True), FILENAME)

    def build_frames(frame):
        chain = []
        f = frame
        while f is not None:
            c = f.f_code
            if c.co_filename == FILENAME and c.co_name not in SKIP_NAMES:
                chain.append(f)
            f = f.f_back
        chain.reverse()  # outermost (global) first, current frame last
        return [{"name": c.f_code.co_name, "line": c.f_lineno, "vars": frame_vars(c)}
                for c in chain]

    pending = set()  # frames in which an exception is currently travelling upwards

    def tracer(frame, event, arg):
        c = frame.f_code
        if c.co_filename != FILENAME or c.co_name in SKIP_NAMES:
            return None
        if event == "call":
            return tracer
        if event == "exception":
            pending.add(id(frame))
            return tracer
        if event == "line":
            pending.discard(id(frame))  # the exception was caught, code carries on
            if not frame.f_lineno:
                return tracer  # skip the invisible "line 0" of an empty program
        if event == "return" and id(frame) in pending:
            pending.discard(id(frame))  # leaving because of an error, not a real return
            return tracer
        if event == "line" or event == "return":
            if len(steps) >= max_steps:
                raise StepLimit()
            is_module = c.co_name == "<module>"
            rec = {"line": frame.f_lineno,
                   "event": "end" if (event == "return" and is_module) else event,
                   "frames": build_frames(frame), "out": out.n}
            if event == "return" and not is_module:
                rec["ret"] = snap(arg)
            steps.append(rec)
        return tracer

    error = None
    truncated = False
    old_out, old_err, old_in = sys.stdout, sys.stderr, sys.stdin
    sys.stdout = sys.stderr = out
    sys.stdin = stdin
    try:
        try:
            compiled = compile(source, FILENAME, "exec")
        except SyntaxError as e:
            error = "".join(traceback.format_exception_only(type(e), e)).rstrip()
        else:
            ns = {"__name__": "__main__", "input": fake_input}
            sys.settrace(tracer)
            try:
                exec(compiled, ns)
            except StepLimit:
                truncated = True
            except SystemExit:
                pass
            except BaseException as e:
                # show only the student's own lines, not our internal helper frames
                te = traceback.TracebackException.from_exception(e)
                te.stack = traceback.StackSummary.from_list(
                    [f for f in te.stack if f.filename == FILENAME])
                error = "".join(te.format()).rstrip()
            finally:
                sys.settrace(None)
    finally:
        sys.stdout, sys.stderr, sys.stdin = old_out, old_err, old_in

    return json.dumps({"steps": steps, "output": "".join(out.parts),
                       "error": error, "truncated": truncated})