# tracer.py - runs the student's code one line at a time and records
# what every variable looks like after each step.
import sys
import io
import json
import types
import re
import difflib
import builtins
import linecache
import traceback
from collections import deque

FILENAME = "untitled.py"          # name shown in tracebacks
MAX_ITEMS = 30                    # longest list/dict we draw in full
MAX_DEPTH = 5                     # how deep we look into nested data
MAX_OBJECTS = 200                 # most class instances drawn per step (trees, linked lists)
_objects = [0]                    # how many instances the current snapshot has used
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
            _objects[0] += 1
            if _objects[0] > MAX_OBJECTS:
                return {"t": "ref", "v": "..."}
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



def _sequence_summary(names):
    """e.g. 'scores has 3 items (valid indexes 0 to 2)' for the lists in `names`."""
    parts = []
    for n, v in names.items():
        if n.startswith("__") or isinstance(v, (types.ModuleType, types.FunctionType, type)):
            continue
        if isinstance(v, (list, tuple, str)):
            size = len(v)
            unit = "character" if isinstance(v, str) else "item"
            if size == 0:
                parts.append("%s is empty" % n)
            else:
                parts.append("%s has %d %s%s (valid indexes 0 to %d)"
                             % (n, size, unit, "" if size == 1 else "s", size - 1))
    return "; ".join(parts[:4])


def _a(word):
    """'an int', 'a str' - the right little word in front of a type name."""
    return ("an " if word[:1].lower() in "aeiou" else "a ") + word


def friendly_hint(e, names):
    """A plain-English tip for the most common beginner errors (or "")."""
    try:
        return _hint(e, names) or ""
    except Exception:
        return ""


def _hint(e, names):
    msg = str(e)
    kind = type(e).__name__

    # ----- syntax problems (the program never started) -----
    if isinstance(e, SyntaxError):
        m = e.msg or msg
        if isinstance(e, IndentationError):
            if "expected an indented block" in m:
                return "The line after a colon must be indented (usually 4 spaces)."
            if "unexpected indent" in m:
                return "This line is indented more than the line above it. Remove the extra spaces."
            if "unindent does not match" in m:
                return ("The indentation does not line up with any earlier line. "
                        "Use 4 spaces for every level and do not mix tabs and spaces.")
            return "The indentation of this line is wrong. Use 4 spaces for each level."
        if "expected ':'" in m:
            return ("Lines that start with if, elif, else, for, while, def, class, try, except "
                    "or with must end with a colon (:).")
        if "was never closed" in m:
            return ("A bracket ( [ { was opened but never closed. "
                    "Look for the missing closing bracket on or just before this line.")
        if "unmatched" in m:
            return "There is a closing bracket with no matching opening bracket."
        if "unterminated string" in m or "unterminated triple" in m:
            return "A quote mark was opened but never closed. Add the matching quote."
        if "Missing parentheses in call to 'print'" in m:
            return "In Python 3, print needs brackets: print(\"hello\")."
        if "'=='" in m and "=" in m:
            return "A single = stores a value. To compare two values (in an if or while) use ==."
        if "invalid decimal literal" in m:
            return "A number is followed by letters (like 2x). Write 2 * x to multiply."
        if "expected 'except' or 'finally'" in m:
            return "A try: block needs an except: (or finally:) block after it."
        return ("Python could not understand this line. Common causes: a missing colon, bracket "
                "or quote on this line or the line before, or a misspelled keyword.")

    # ----- errors while the program runs -----
    if isinstance(e, UnboundLocalError):
        return ("A variable is used inside a function before it has a value. Assigning to a name "
                "inside a function makes it local, so give it a value first (or use global).")
    if isinstance(e, NameError):
        word = getattr(e, "name", None) or (re.findall(r"'([^']+)'", msg) or ["?"])[0]
        pool = [n for n in names if not n.startswith("__")] + dir(builtins)
        close = difflib.get_close_matches(word, pool, n=1)
        tip = " Did you mean '%s'?" % close[0] if close else ""
        return ("Python does not know the name '%s'. Check the spelling (capital letters matter) "
                "and make sure it is given a value on an earlier line.%s" % (word, tip))
    if isinstance(e, IndexError):
        if "pop from empty" in msg:
            return "pop() was used on an empty list. Check the list has items first (if my_list:)."
        info = _sequence_summary(names)
        more = (" Here: " + info + ".") if info else ""
        return ("You asked for an item that is not there. Indexes start at 0, so the last valid "
                "index is len(list) - 1." + more)
    if isinstance(e, KeyError):
        key = e.args[0] if e.args else "?"
        dicts = [n + " has keys " + ", ".join(repr(k) for k in list(v)[:5])
                 for n, v in names.items()
                 if isinstance(v, dict) and not n.startswith("__")]
        more = (" Here: " + "; ".join(dicts[:3]) + ".") if dicts else ""
        return ("The key %r is not in the dictionary. Use d.get(key) or check "
                "'if key in d' first.%s" % (key, more))
    if isinstance(e, ZeroDivisionError):
        return ("Something was divided by zero (with /, // or %). Print the divisor, or check it "
                "is not 0 before dividing.")
    if isinstance(e, RecursionError):
        return ("A function keeps calling itself without stopping. Add a base case (a condition "
                "that returns without calling itself) and make every call move towards it.")
    if isinstance(e, ModuleNotFoundError):
        return ("This visualizer only includes Python's standard library, so packages such as "
                "numpy or pandas are not available here.")
    if isinstance(e, EOFError):
        return "Add another value to the Input box under the editor (one value per line)."
    if isinstance(e, AssertionError):
        return "An assert failed: the condition after the word assert was False."
    if isinstance(e, AttributeError):
        m = re.match(r"'(\w+)' object has no attribute '(\w+)'", msg)
        if m and m.group(1) == "NoneType":
            return ("A variable is None here, so it has no .%s. In a linked list or tree this "
                    "usually means you went past the last node: check 'if node is not None' "
                    "first." % m.group(2))
        if m:
            return ("%s has no attribute or method called '%s'. Check the spelling (capital "
                    "letters matter) and what type the variable really is."
                    % (_a(m.group(1)).capitalize(), m.group(2)))
    if isinstance(e, ValueError):
        m = re.match(r"invalid literal for int\(\) with base \d+: (.*)", msg)
        if m:
            return ("int() can only convert text that looks like a whole number, but it got %s. "
                    "Check for letters, spaces or decimals (and the Input box)." % m.group(1))
        if "could not convert string to float" in msg:
            return "float() can only convert text that looks like a number, such as '3.14'."
        if "values to unpack" in msg:
            return ("The number of variables on the left of = must match the number of values on "
                    "the right.")
        if "not in list" in msg:
            return "remove() needs an item that is in the list. Check with 'if x in my_list' first."
    if isinstance(e, TypeError):
        m = re.match(r"unsupported operand type\(s\) for ([^:]+): '(\w+)' and '(\w+)'", msg)
        if m:
            return ("You used %s between %s and %s, which Python cannot combine. Convert one "
                    "of them first, for example int(...) or str(...)."
                    % (m.group(1), _a(m.group(2)), _a(m.group(3))))
        if "can only concatenate str" in msg or "must be str, not" in msg:
            return ("You tried to join text and a number with +. Use str(number), or an f-string "
                    "like f\"Total: {total}\".")
        if "NoneType" in msg:
            return ("A variable is None here. A function returns None when it has no return "
                    "statement, and methods like list.sort() and list.append() return None.")
        if "object is not callable" in msg:
            return ("You put () after something that is not a function. Check for a variable "
                    "with the same name as a function.")
        if "positional argument" in msg:
            return ("The number of values in the call does not match the function definition. "
                    "Count the parameters in def and the arguments in the call.")
        if "not subscriptable" in msg:
            return "You used [] on a value that is not a list, string, tuple or dictionary."
        if "unhashable type" in msg:
            return "Lists and dictionaries cannot be dictionary keys or set items. Use a tuple."
        if "is not iterable" in msg:
            return "You looped over something that is not a collection. To repeat n times use range(n)."
        if "list indices must be integers" in msg or "cannot be interpreted as an integer" in msg:
            return "A whole number was needed here (for an index or range). Use int(...) to convert."
        return ("The types of the values do not fit this operation. Print the values and "
                "type(value) to check what they really are.")
    return ""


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
        _objects[0] = 0  # fresh budget for this step's snapshot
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
    hint = ""
    truncated = False
    old_out, old_err, old_in = sys.stdout, sys.stderr, sys.stdin
    sys.stdout = sys.stderr = out
    sys.stdin = stdin
    try:
        try:
            compiled = compile(source, FILENAME, "exec")
        except SyntaxError as e:
            error = "".join(traceback.format_exception_only(type(e), e)).rstrip()
            hint = friendly_hint(e, {})
        else:
            ns = {"__name__": "__main__", "input": fake_input}
            sys.settrace(tracer)
            try:
                exec(compiled, ns)
            except StepLimit:
                truncated = True
                deep = len(steps[-1]["frames"]) if steps else 0
                if deep > 50:
                    hint = ("The program went more than 50 calls deep: a function probably keeps "
                            "calling itself. Check that it has a base case and moves towards it.")
                else:
                    hint = ("The program ran for more than %d steps. This usually means an endless "
                            "loop: check that the loop condition can become False (and that the "
                            "variable it uses changes inside the loop)." % max_steps)
            except SystemExit:
                pass
            except BaseException as e:
                # show only the student's own lines, not our internal helper frames
                te = traceback.TracebackException.from_exception(e)
                te.stack = traceback.StackSummary.from_list(
                    [f for f in te.stack if f.filename == FILENAME])
                error = "".join(te.format()).rstrip()
                # the variables of the line that failed help to explain the error
                tb = e.__traceback__
                last = None
                while tb is not None:
                    if tb.tb_frame.f_code.co_filename == FILENAME:
                        last = tb.tb_frame
                    tb = tb.tb_next
                hint = friendly_hint(e, dict(last.f_locals) if last is not None else {})
            finally:
                sys.settrace(None)
    finally:
        sys.stdout, sys.stderr, sys.stdin = old_out, old_err, old_in

    return json.dumps({"steps": steps, "output": "".join(out.parts),
                       "error": error, "truncated": truncated,
                       "hint": hint})