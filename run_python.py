"""Run a page's python blocks in order in one shared namespace (like a notebook).
stdin: JSON list of code strings. stdout: JSON list of {stdout, error}."""
import contextlib
import io
import json
import sys
import traceback

ns = {"__name__": "__main__"}
results = []
for code in json.load(sys.stdin):
    buf = io.StringIO()
    error = None
    with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
        try:
            exec(compile(code, "<block>", "exec"), ns)
        except Exception:
            error = traceback.format_exc()
    results.append({"stdout": buf.getvalue(), "error": error})
print(json.dumps(results))
