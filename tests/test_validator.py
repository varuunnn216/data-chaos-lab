import pytest

from chaoslab.validator import UnsafeCode, validate


@pytest.mark.parametrize("body", [
    "return df", "return df.copy()", "return df.drop_duplicates()",
    "df['x'] = df['x'].fillna(df['x'].median())\nreturn df",
    "return df.loc[df['active'].eq(True)]",
    "for key in df.columns:\n    df[key] = df[key].copy()\nreturn df",
    "return df.rename(columns={'x': 'y'})",
    "return df.apply(lambda column: column.fillna(0))",
    "while True:\n    pass\nreturn df",
    "return df[['a', 'b']]",
])
def test_valid_syntax(body):
    assert validate("def clean(df):\n    " + body.replace("\n", "\n    "))


@pytest.mark.parametrize("module", [
    "os", "sys", "subprocess", "socket", "requests", "urllib", "importlib", "js",
    "pyodide", "builtins", "pandas.io", "numpy.lib", "pathlib", "pickle", "marshal",
])
def test_forbidden_imports(module):
    with pytest.raises(UnsafeCode):
        validate(f"import {module}\ndef clean(df):\n    return df")


@pytest.mark.parametrize("expression", [
    "open('sample')", "eval('2')", "exec('pass')", "compile('', '', 'exec')",
    "__import__('math')", "globals()", "locals()", "vars(df)", "getattr(df, 'index')",
    "df.__class__", "df._mgr", "df.to_pickle('sample')", "df.to_csv('sample')",
    "df.to_json('sample')", "df.pipe(list)", "df.query('x > 1')",
    "df.eval('x + 1')", "df.copy(**{})", "{**{}}", "df[*(1, 2)]",
    "(count := 1)", "df[...].__dict__", "df.to_sql('table')", "df.to_clipboard()",
    "df.attrs", "df.__reduce__()", "[x for _hidden in []]", "type(df)", "help(df)",
])
def test_rejects_restricted_calls_or_syntax(expression):
    with pytest.raises(UnsafeCode):
        validate(f"def clean(df):\n    return {expression}")


@pytest.mark.parametrize("source", [
    "", "x = 1\ndef clean(df): return df", "def clean(df=None): return df",
    "def clean(x): return x", "def Clean(df): return df",
    "def clean(df): return df\ndef extra(df): return df", "async def clean(df): return df",
    "def clean(df, *args): return df", "def clean(df, /): return df",
    "def clean(df) -> object: return df", "def clean(df: int): return df",
    "from pandas import *\ndef clean(df): return df", "from . import pandas\ndef clean(df): return df",
    "import pandas as _pd\ndef clean(df): return df", "@list\ndef clean(df): return df",
    "def clean(df):\n    try:\n        return df\n    except:\n        return df",
    "def clean(df):\n    def helper(): return df\n    return helper()",
    "def clean(df):\n    return '" + "a" * 16_000 + "'",
])
def test_rejects_wrong_module_shape(source):
    with pytest.raises(UnsafeCode):
        validate(source)


def test_allowlisted_import():
    assert validate("import pandas as pd\nfrom math import sqrt\ndef clean(df): return df.copy()")
