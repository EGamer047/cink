import ast
import os
from pathlib import Path

tree = ast.parse(Path("app/main.py").read_text(encoding="utf8"))
versions = [keyword.value.value for node in ast.walk(tree)
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
            and node.func.id == "FastAPI"
            for keyword in node.keywords if keyword.arg == "version"
            and isinstance(keyword.value, ast.Constant)]
if versions != [os.environ["RELEASE_TAG"].removeprefix("v")]:
    raise SystemExit("Release tag must match the application version.")
