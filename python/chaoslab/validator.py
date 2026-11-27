"""Fail-closed syntax checks for packaged cleaners.

The validator is a compatibility policy. Worker isolation provides the
execution boundary.
"""

import ast
import builtins

IMPORTS = {"pandas", "numpy", "re", "math", "datetime", "string", "collections", "unicodedata"}
SAFE_BUILTINS = {name: getattr(builtins, name) for name in (
    "abs", "all", "any", "bool", "dict", "enumerate", "float", "int", "isinstance",
    "len", "list", "map", "max", "min", "range", "round", "set", "sorted", "str",
    "sum", "tuple", "zip",
)}
METHODS = frozenset("""
DataFrame Series NA nan isna notna inf where clip select_dtypes
to_numeric to_datetime median mean abs round columns index loc iloc at iat str
strip lstrip rstrip lower upper casefold split title replace contains
match fullmatch copy drop_duplicates dropna fillna astype duplicated apply map
between isin unique mode count sum min max rename sort_values eq ne
groupby transform quantile shape dtypes dtype dt normalize
startswith endswith get items keys values append add update
search sub findall escape compile
sqrt log exp isfinite floor ceil
datetime date timedelta timezone strptime fromisoformat isoformat
""".split()) - {"compile"}
BANNED = frozenset("""
open eval exec compile __import__ globals locals vars setattr delattr getattr
dir help input print breakpoint object type super memoryview bytes bytearray
os sys subprocess socket requests urllib importlib js pyodide builtins
""".split())
NODES = (
    ast.Module, ast.FunctionDef, ast.arguments, ast.arg, ast.Import, ast.ImportFrom,
    ast.alias, ast.Assign, ast.AugAssign, ast.Return, ast.For, ast.While,
    ast.If, ast.Break, ast.Continue, ast.Pass, ast.Expr, ast.Name, ast.Constant,
    ast.Attribute, ast.Subscript, ast.Slice, ast.Call, ast.keyword, ast.List, ast.Tuple,
    ast.Set, ast.Dict, ast.IfExp, ast.BoolOp, ast.BinOp, ast.UnaryOp, ast.Compare,
    ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp, ast.comprehension,
    ast.Lambda, ast.JoinedStr, ast.FormattedValue, ast.Load, ast.Store,
    ast.operator, ast.unaryop, ast.boolop, ast.cmpop,
)


class UnsafeCode(ValueError):
    """A packaged cleaner falls outside the supported subset."""


def clean_name(name):
    return name.isidentifier() and not name.startswith("_") and name not in BANNED


def validate(source):
    if not isinstance(source, str) or not 0 < len(source) <= 16_000:
        raise UnsafeCode("Cleaner exceeds its source size limit.")
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError, RecursionError) as error:
        raise UnsafeCode("Cleaner has invalid Python syntax.") from error

    defs = [node for node in tree.body if isinstance(node, ast.FunctionDef)]
    if len(defs) != 1 or defs[0].name != "clean":
        raise UnsafeCode("Provide exactly one clean(df) function.")
    function = defs[0]
    args = function.args
    if (len(args.args) != 1 or args.args[0].arg != "df" or args.defaults or args.kwonlyargs
            or args.posonlyargs or args.vararg or args.kwarg or function.decorator_list
            or function.returns or function.type_params or args.args[0].annotation):
        raise UnsafeCode("Use a plain clean(df) signature.")
    if any(not isinstance(node, (ast.Import, ast.ImportFrom)) and node is not function for node in tree.body):
        raise UnsafeCode("Only imports and clean(df) may appear at module scope.")

    for index, node in enumerate(ast.walk(tree)):
        if index > 2000 or not isinstance(node, NODES):
            raise UnsafeCode("Unsupported Python syntax.")
        if isinstance(node, ast.FunctionDef) and node is not function:
            raise UnsafeCode("Nested definitions are unsupported.")
        if isinstance(node, ast.ImportFrom):
            if node.level or node.module not in IMPORTS or any(alias.name not in METHODS for alias in node.names):
                raise UnsafeCode("Import outside the allowlist.")
        if isinstance(node, ast.Import) and any(alias.name not in IMPORTS for alias in node.names):
            raise UnsafeCode("Import outside the allowlist.")
        if isinstance(node, ast.alias) and node.asname and not clean_name(node.asname):
            raise UnsafeCode("Invalid import alias.")
        if isinstance(node, (ast.Name, ast.arg)):
            name = node.id if isinstance(node, ast.Name) else node.arg
            if not clean_name(name):
                raise UnsafeCode("Invalid or restricted name.")
        if isinstance(node, ast.Attribute) and node.attr not in METHODS:
            raise UnsafeCode("Attribute outside the allowlist.")
        if isinstance(node, ast.keyword) and (node.arg is None or not clean_name(node.arg)):
            raise UnsafeCode("Invalid keyword argument.")
        if isinstance(node, ast.Dict) and None in node.keys:
            raise UnsafeCode("Dictionary unpacking is unsupported.")
    return tree


def load_cleaner(source):
    tree = validate(source)
    import importlib

    def allowed_import(name, _globals=None, _locals=None, fromlist=(), level=0):
        if level or name not in IMPORTS:
            raise UnsafeCode("Import outside the allowlist.")
        if fromlist and any(attr not in METHODS for attr in fromlist):
            raise UnsafeCode("Import outside the allowlist.")
        return importlib.import_module(name)

    namespace = {"__builtins__": {**SAFE_BUILTINS, "__import__": allowed_import}}
    exec(compile(tree, "<packaged cleaner>", "exec"), namespace)
    return namespace["clean"]
