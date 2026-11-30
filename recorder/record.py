"""Offline capture and AST validation. Cleaner execution is a separate operation."""

from argparse import ArgumentParser
from datetime import datetime, timezone
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import re
from time import sleep

from chaoslab.chaos import PRESETS, corrupt
from chaoslab.datasets import SCHEMAS, generate
from chaoslab.validator import UnsafeCode, validate

from .credentials import load_keys
from .provider import (
    DEFAULT_GROQ_MAX_COMPLETION_TOKENS,
    DISABLED_PROVIDERS,
    ENDPOINTS,
    ProviderFailure,
    provider_request,
)

PROMPT_VERSION = "pandas-clean-v2"
TERMINAL_STATUSES = {"clean", "failed"}
MAX_ROUNDS = 2
RETRY_LIMIT = 2
BACKOFF_BASE_SECONDS = 30
MAX_CONSECUTIVE_503 = 2


class BudgetReached(Exception):
    pass


def atomic_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n")
    temp.replace(path)


def prompt_for(dataset, seed):
    schema = SCHEMAS[dataset]
    dirty, _ = corrupt(generate(dataset, seed), schema, seed, PRESETS["rough"])
    # Choose the sample only from the corrupted data. No ledger, truth, or held-out seed is shared.
    sample = dirty.sample(n=min(18, len(dirty)), random_state=seed)
    summary = {
        column: {"kind": field.kind, "min_valid": field.minimum, "max_valid": field.maximum,
                 "allowed": field.choices, "pattern": field.pattern,
                 "observed_missing": int(dirty[column].isna().sum()),
                 "distinct_observed": int(dirty[column].nunique(dropna=True))}
        for column, field in schema.fields.items()
    }
    units = {col: list(spec) for col, spec in schema.units.items()}
    return (
        "Write one plain Python function `def clean(df):` that returns a cleaned pandas DataFrame.\n\n"
        "ENVIRONMENT & AST SANDBOX CONSTRAINTS:\n"
        "- Runtime: Python 3.13.2, pandas 2.3.3, NumPy 2.2.5.\n"
        "- Allowed imports ONLY: pandas, numpy, re, math, datetime, string, collections, unicodedata.\n"
        "- No I/O, no network, no printing, no dunder attributes, no nested `def`, no `try/except`, "
        "no type annotations or default arguments on `clean(df)`.\n"
        "- Module scope may contain ONLY imports and `def clean(df):`. Return plain Python source alone (no prose).\n\n"
        "PANDAS 2.3 COMPATIBILITY CHEAT SHEET:\n"
        "- Use `Series.between(low, high, inclusive=\"both\")` — NEVER `inclusive=True` or `inclusive=False`.\n"
        "- Never use `DataFrame.append` (removed in pandas 2.x).\n"
        "- Use `groupby(...).transform(...)` cleanly without deprecated arguments.\n"
        "- Preserve valid original offsets when parsing mixed-offset timestamps, and avoid `errors=\"coerce\"` "
        "where it would erase valid values.\n\n"
        "CLEANING RULES:\n"
        "- Work on `df = df.copy()`. Preserve the input index, row order, and row count except for exact or "
        "clearly duplicate rows (keep the first occurrence); do NOT delete original rows unless clearly duplicate.\n"
        "- Fix whitespace, encoding, and case problems in text and categorical fields.\n"
        "- Check that values fit their column's valid domain, range, pattern, and canonical format "
        "(ISO `YYYY-MM-DD` for dates, ISO-8601 with offset preserved for timestamps).\n"
        "- Use the data dictionary's unit columns where present.\n"
        "- Do NOT replace unparseable or out-of-range values with NaN/None unless no repair is possible "
        "(nulls are not schema-valid).\n"
        "- Make `clean(df)` strictly idempotent: `clean(clean(df)).equals(clean(df))`.\n\n"
        "DATA DICTIONARY & SAMPLE (synthetic dev data only; no ledger or ground truth):\n"
        f"Dataset: {dataset}\n"
        f"Primary keys: {json.dumps(list(schema.keys))}\n"
        f"Unit columns (value_col -> [unit_col, unit_a, unit_b]): {json.dumps(units)}\n"
        f"Columns (kind, min_valid, max_valid, allowed, pattern, observed_missing, distinct_observed): {json.dumps(summary)}\n"
        f"Sample (18 corrupted rows from dev seed {seed}, rough preset): {sample.to_json(orient='records')}"
    )


def source_only(text):
    text = text.strip()
    match = re.fullmatch(r"```(?:python|py)?\s*\n(.*?)\n```", text, re.DOTALL | re.IGNORECASE)
    return (match.group(1) if match else text).strip()


def secret_present(text):
    names = [env for env, _ in ENDPOINTS.values() if env]
    if any(key and key in text for key in (os.getenv(name) for name in names)):
        return True
    return bool(re.search(r"(gsk_|csk-|sk-|AIza)[A-Za-z0-9_-]{16,}", text))


def capture(provider, model, prompt, request, wait=sleep, previous=None):
    attempts = list(previous["attempts"]) if previous else []
    start_round = previous.get("repairRound", 0) if previous else 0
    for round_index in range(start_round, MAX_ROUNDS + 1):
        if round_index:
            current_prompt = prompt + "\nThe last response failed local AST validation. Return only plain, allowlisted Python."
        else:
            current_prompt = prompt
        for attempt in range(RETRY_LIMIT):
            try:
                reply = request(provider, model, current_prompt)
                break
            except BudgetReached:
                return {"status": "paused_budget", "attempts": attempts, "code": None, "repairRound": round_index}
            except ProviderFailure as error:
                attempts.append({"failureClass": "infrastructure", "reason": error.code,
                                 "retryAfterSeconds": error.retry_after, **error.diagnostics})
                if not error.retry or attempt == RETRY_LIMIT - 1:
                    return {"status": "infra_failed", "attempts": attempts, "code": None, "repairRound": round_index}
                wait(max(BACKOFF_BASE_SECONDS * (2 ** attempt), error.retry_after))
        code = source_only(reply.source)
        info = {"inputTokens": reply.input_tokens, "outputTokens": reply.output_tokens, "latencyMs": reply.latency_ms}
        try:
            if secret_present(code):
                raise UnsafeCode("Credential pattern detected.")
            validate(code)
        except UnsafeCode:
            attempts.append({**info, "failureClass": "agent", "reason": "validation_failed"})
            continue
        attempts.append(info)
        return {"status": "clean", "attempts": attempts, "code": code}
    return {"status": "failed", "attempts": attempts, "code": None}


def estimate_tokens(prompt, max_completion_tokens, tpm=0):
    prompt_tokens = max(1, math.ceil(len(prompt) / 3.5))
    expected = prompt_tokens + max_completion_tokens
    if tpm > 0:
        return min(expected, tpm)
    return expected


class RequestBudget:
    def __init__(
        self,
        path,
        daily,
        rpm,
        rpd,
        provider,
        *,
        tpm=0,
        max_completion_tokens=DEFAULT_GROQ_MAX_COMPLETION_TOKENS,
        wait=sleep,
        now_fn=None,
        transport=provider_request,
    ):
        self.path = path
        self.daily = daily
        self.rpm = rpm
        self.rpd = rpd
        self.provider = provider
        self.tpm = tpm
        self.max_completion_tokens = max_completion_tokens
        self.wait = wait
        self.now_fn = now_fn or (lambda: datetime.now(timezone.utc))
        self.transport = transport

    def _pace_tpm(self, state, expected, now_ts):
        if self.tpm <= 0:
            return now_ts
        windows = state.setdefault("token_window", {})
        entries = [item for item in windows.get(self.provider, []) if now_ts - item[0] < 60.0]
        used = sum(item[1] for item in entries)
        if entries and used + expected > self.tpm:
            # Wait for enough of the 60s sliding token window to refill; never retry inside the same window.
            oldest_ts = entries[0][0]
            delay = max(0.0, 60.5 - (now_ts - oldest_ts))
            if delay > 0:
                self.wait(delay)
                now_ts = self.now_fn().timestamp()
                entries = [item for item in entries if now_ts - item[0] < 60.0]
        windows[self.provider] = entries
        return now_ts

    def request(self, provider, model, prompt):
        now = self.now_fn()
        try:
            state = json.loads(self.path.read_text())
        except FileNotFoundError:
            state = {"day": None, "counts": {}, "last": {}}
        day = now.date().isoformat()
        if state["day"] != day:
            state = {"day": day, "counts": {}, "last": {}}
        stops = state.setdefault("stopped", [])
        if self.provider in stops:
            raise BudgetReached
        count = state["counts"].get(self.provider, 0)
        if sum(state["counts"].values()) >= self.daily or count >= self.rpd:
            raise BudgetReached
        expected = estimate_tokens(prompt, self.max_completion_tokens, self.tpm)
        now_ts = now.timestamp()
        since = now_ts - state["last"].get(self.provider, 0)
        rpm_delay = max(0.0, 60.0 / self.rpm - since)
        if rpm_delay > 0:
            self.wait(rpm_delay)
            now_ts = self.now_fn().timestamp()
        now_ts = self._pace_tpm(state, expected, now_ts)
        state["counts"][self.provider] = count + 1
        state["last"][self.provider] = now_ts
        if self.tpm > 0:
            state.setdefault("token_window", {}).setdefault(self.provider, []).append([now_ts, expected])
        atomic_json(self.path, state)
        try:
            kwargs = {"max_completion_tokens": self.max_completion_tokens} if provider == "groq" else {}
            reply = self.transport(provider, model, prompt, **kwargs)
            state.setdefault("consecutive_503", {})[self.provider] = 0
            if self.tpm > 0 and reply.input_tokens is not None and reply.output_tokens is not None:
                actual = reply.input_tokens + reply.output_tokens
                window = state.setdefault("token_window", {}).setdefault(self.provider, [])
                if window:
                    window[-1][1] = actual
            atomic_json(self.path, state)
            return reply
        except ProviderFailure as error:
            if error.code == "rate_limit":
                if self.provider not in stops:
                    stops.append(self.provider)
                atomic_json(self.path, state)
                raise ProviderFailure(error.code, retry=False, retry_after=error.retry_after,
                                      diagnostics=error.diagnostics) from None
            consec = state.setdefault("consecutive_503", {})
            if error.code == "provider_unavailable" and error.diagnostics.get("httpStatus") == 503:
                consec[self.provider] = consec.get(self.provider, 0) + 1
                if consec[self.provider] >= MAX_CONSECUTIVE_503:
                    if self.provider not in stops:
                        stops.append(self.provider)
                    atomic_json(self.path, state)
                    raise ProviderFailure(error.code, retry=False, retry_after=error.retry_after,
                                          diagnostics=error.diagnostics) from None
                atomic_json(self.path, state)
            else:
                consec[self.provider] = 0
                atomic_json(self.path, state)
            raise


def main():
    parser = ArgumentParser()
    parser.add_argument("--provider", required=True, choices=ENDPOINTS)
    parser.add_argument("--model", required=True)
    parser.add_argument("--dataset", choices=SCHEMAS, required=True)
    parser.add_argument("--dev-seed", type=int, required=True)
    parser.add_argument("--pass-id", type=int, choices=range(1, 4), required=True)
    parser.add_argument("--daily-budget", type=int, required=True)
    parser.add_argument("--rpm", type=int, required=True)
    parser.add_argument("--rpd", type=int, required=True)
    parser.add_argument("--tpm", type=int, default=0)
    parser.add_argument("--max-completion-tokens", type=int, default=DEFAULT_GROQ_MAX_COMPLETION_TOKENS)
    parser.add_argument("--confirm-free-tier", action="store_true", required=True)
    parser.add_argument("--allow-disabled-provider", action="store_true")
    parser.add_argument("--output", type=Path, default=Path("recordings"))
    parser.add_argument("--state", type=Path, default=Path("recorder/.budget.json"))
    args = parser.parse_args()
    if args.provider in DISABLED_PROVIDERS and not args.allow_disabled_provider:
        parser.error(f"Provider '{args.provider}' is disabled by default. Pass --allow-disabled-provider to override.")
    key_path = os.getenv("CHAOSLAB_KEYS_FILE")
    if key_path:
        try:
            os.environ.update(load_keys(Path(key_path)))
        except ValueError as error:
            parser.error(str(error))
    if min(args.daily_budget, args.rpm, args.rpd, args.max_completion_tokens) < 1 or args.tpm < 0:
        parser.error("Budgets and limits must be positive.")
    if not 0 <= args.dev_seed <= 0xffffffff or secret_present(args.model):
        parser.error("Invalid dev seed or model identifier.")
    identity = {"provider": args.provider, "model": args.model, "dataset": args.dataset,
                "devSeed": args.dev_seed, "pass": args.pass_id, "promptVersion": PROMPT_VERSION}
    slug = sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()[:16]
    destination = args.output / f"{slug}.json"
    previous = None
    if destination.exists():
        previous = json.loads(destination.read_text())
        if previous["status"] in TERMINAL_STATUSES:
            print(f"Already recorded {slug}.")
            return
    budget = RequestBudget(
        args.state,
        args.daily_budget,
        args.rpm,
        args.rpd,
        args.provider,
        tpm=args.tpm,
        max_completion_tokens=args.max_completion_tokens,
    )
    outcome = capture(
        args.provider, args.model, prompt_for(args.dataset, args.dev_seed), budget.request, previous=previous,
    )
    atomic_json(destination, {**identity, **outcome})
    print(f"{slug} {outcome['status']}")


if __name__ == "__main__":
    main()
