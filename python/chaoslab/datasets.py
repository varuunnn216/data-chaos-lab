"""Seeded synthetic tables and their validation contracts."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import re

import numpy as np
import pandas as pd


@dataclass(frozen=True)
class Field:
    kind: str
    minimum: float | None = None
    maximum: float | None = None
    choices: tuple = ()
    pattern: str | None = None

    def valid(self, value):
        if pd.isna(value):
            return False
        if self.kind in {"integer", "number"}:
            if not isinstance(value, (int, float, np.integer, np.floating)):
                return False
            return (
                np.isfinite(value)
                and (self.kind != "integer" or float(value).is_integer())
                and (self.minimum is None or value >= self.minimum)
                and (self.maximum is None or value <= self.maximum)
            )
        if self.kind in {"date", "timestamp"}:
            try:
                stamp = datetime.fromisoformat(str(value))
                if self.kind == "timestamp":
                    return stamp.tzinfo is not None
                return stamp.date().isoformat() == value
            except ValueError:
                return False
        return (
            isinstance(value, str) and bool(value)
            and (not self.choices or value in self.choices)
            and (self.pattern is None or re.fullmatch(self.pattern, value) is not None)
        )


@dataclass(frozen=True)
class Schema:
    rows: int
    keys: tuple
    fields: dict
    units: dict
    swaps: tuple


SCHEMAS = {
    "orders": Schema(1000, ("order_id",), {
        "order_id": Field("text", pattern=r"O[0-9]{5}"),
        "customer": Field("text"),
        "email": Field("text", pattern=r"[^@\s]+@example\.invalid"),
        "product": Field("text", pattern=r"P[0-9]{3}"),
        "order_date": Field("date"),
        "quantity": Field("integer", 1, 24),
        "unit_price": Field("number", 0, 25000),
        "currency": Field("text", choices=("USD", "INR")),
        "country": Field("text", choices=("US", "IN")),
        "status": Field("text", choices=("delivered", "pending", "cancelled")),
    }, {"unit_price": ("currency", "USD", "INR")}, (("country", "status"),)),
    "sensors": Schema(2000, ("device_id", "timestamp"), {
        "device_id": Field("text", pattern=r"D[0-9]{3}"),
        "timestamp": Field("timestamp"),
        "temperature": Field("number", -90, 200),
        "temperature_unit": Field("text", choices=("C", "F")),
        "humidity": Field("number", 0, 100),
        "battery": Field("number", 0, 100),
        "firmware": Field("text", pattern=r"[0-9]+\.[0-9]+\.[0-9]+"),
        "status": Field("text", choices=("online", "degraded", "offline")),
    }, {"temperature": ("temperature_unit", "C", "F")}, (("humidity", "battery"),)),
    "catalog": Schema(600, ("sku",), {
        "sku": Field("text", pattern=r"SKU-[A-Z]+-[0-9]{5}"),
        "product": Field("text"),
        "category": Field("text", choices=("tools", "decor", "storage")),
        "weight": Field("number", 0.01, 100),
        "weight_unit": Field("text", choices=("kg", "lb")),
        "length_cm": Field("number", 0.1, 250),
        "width_cm": Field("number", 0.1, 250),
        "height_cm": Field("number", 0.1, 250),
        "release_date": Field("date"),
        "description": Field("text"),
    }, {"weight": ("weight_unit", "kg", "lb")}, (("length_cm", "width_cm"),)),
}

FX_INR_PER_USD = 80
LB_PER_KG = 2.2046226218487757
EPOCH = datetime(2024, 1, 1, tzinfo=timezone.utc)


def generate(name, seed):
    schema = SCHEMAS[name]
    rng = np.random.default_rng(seed)
    rows = []
    for i in range(schema.rows):
        if name == "orders":
            currency = str(rng.choice(("USD", "INR")))
            price = int(rng.integers(199, 20000)) / 100
            rows.append((
                f"O{i:05d}", f"Customer {i:05d}", f"customer{i}@example.invalid",
                f"P{rng.integers(100):03d}",
                (EPOCH + timedelta(days=int(rng.integers(365)))).date().isoformat(),
                int(rng.integers(1, 25)),
                price * (FX_INR_PER_USD if currency == "INR" else 1),
                currency, "IN" if currency == "INR" else "US",
                str(rng.choice(schema.fields["status"].choices)),
            ))
        elif name == "sensors":
            zone = timezone(timedelta(minutes=int(rng.choice((-300, 0, 330)))))
            stamp = (EPOCH + timedelta(minutes=i)).astimezone(zone).isoformat()
            unit = str(rng.choice(("C", "F")))
            temp = round(float(rng.normal(22, 5)), 2)
            rows.append((
                f"D{i % 48:03d}", stamp, temp if unit == "C" else temp * 1.8 + 32,
                unit, round(float(rng.uniform(10, 90)), 2),
                round(float(rng.uniform(1, 100)), 2), f"1.{rng.integers(5)}.0",
                str(rng.choice(schema.fields["status"].choices)),
            ))
        else:
            category = str(rng.choice(schema.fields["category"].choices))
            material = str(rng.choice(("Birch", "Slate", "Linen", "Copper")))
            unit = str(rng.choice(("kg", "lb")))
            weight = round(float(rng.uniform(0.15, 15)), 2)
            rows.append((
                f"SKU-{category.upper()}-{i:05d}", f"{material} {category} {i:05d}",
                category, weight if unit == "kg" else weight * LB_PER_KG, unit,
                *[round(float(size), 2) for size in rng.uniform(1, 150, 3)],
                (EPOCH + timedelta(days=int(rng.integers(365)))).date().isoformat(),
                f"{material} finish for everyday indoor use.",
            ))
    frame = pd.DataFrame(rows, columns=list(schema.fields), dtype=object)
    frame.index.name = "row_id"
    return frame
