"""Offline capture and AST validation. Cleaner execution is a separate operation."""

from argparse import ArgumentParser
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import re
from time import sleep

from chaoslab.chaos import PRESETS, corrupt
from chaoslab.datasets import SCHEMAS, generate
from chaoslab.validator import UnsafeCode, validate

from .credentials import load_keys
from .provider import DISABLED_PROVIDERS, ENDPOINTS, ProviderFailure, provider_request

PROMPT_VERSION = "pandas-clean-v1"
TERMINAL_STATUSES = {"clean", "failed"}
MAX_ROUNDS = 2
RETRY_LIMIT = 3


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
    sample = dirty.sample(n=min(6, len(dirty)), random_state=seed)
    summary = {
        column: {"kind": field.kind, "min_valid": field.minimum, "max_valid": field.maximum,
                 "allowed": field.choices, "pattern": field.pattern,
                 "missing": int(dirty[column].isna().sum()),
                 "distinct_observed": int(dirty[column].nunique(dropna=True))}
        for column, field in schema.fields.items()
    }
    return (
        "Write one plain Python function clean(df) returning a pandas DataFrame. Preserve the input index for "
        "original rows and remove duplicate rows when identifiable. Use only pandas, numpy, re, math, datetime, "
        "string, collections, and unicodedata imports. Use public data-cleaning operations only. Return Python "
        "source alone. The data is synthetic and the following sample is corrupted. "
        f"Dataset {dataset}. Schema: {json.dumps(summary)}. Sample: {sample.to_json(orient='records')}."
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
                wait(max(2 ** attempt, error.retry_after))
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


class RequestBudget:
    def __init__(self, path, daily, rpm, rpd, provider):
        self.path = path
        self.daily = daily
        self.rpm = rpm
        self.rpd = rpd
        self.provider = provider

    def request(self, provider, model, prompt):
        now = datetime.now(timezone.utc)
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
        since = now.timestamp() - state["last"].get(self.provider, 0)
        sleep(max(0, 60 / self.rpm - since))
        state["counts"][self.provider] = count + 1
        state["last"][self.provider] = datetime.now(timezone.utc).timestamp()
        atomic_json(self.path, state)
        try:
            return provider_request(provider, model, prompt)
        except ProviderFailure as error:
            if error.code == "rate_limit":
                stops.append(self.provider)
                atomic_json(self.path, state)
                raise ProviderFailure(error.code, retry=False, retry_after=error.retry_after,
                                      diagnostics=error.diagnostics) from None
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
    if min(args.daily_budget, args.rpm, args.rpd) < 1:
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
    budget = RequestBudget(args.state, args.daily_budget, args.rpm, args.rpd, args.provider)
    outcome = capture(
        args.provider, args.model, prompt_for(args.dataset, args.dev_seed), budget.request, previous=previous,
    )
    atomic_json(destination, {**identity, **outcome})
    print(f"{slug} {outcome['status']}")


if __name__ == "__main__":
    main()
