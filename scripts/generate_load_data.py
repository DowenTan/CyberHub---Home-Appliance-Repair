#!/usr/bin/env python3
"""Synthetic 20k Load Test Data Generator (C15).

STRICT SAFETY CONSTRAINTS:
1. Requires explicit '--test-only' argument.
2. Checks that ENV is NOT 'production'.
3. Generates 20,000 synthetic repair requests, appliances, and customers for performance profiling.
"""

import argparse
import json
import os
import random
import sys
import uuid
from datetime import datetime, timedelta, timezone

APPLIANCE_BRANDS = ["Samsung", "LG", "Panasonic", "Toshiba", "Electrolux", "Sharp", "Midea"]
APPLIANCE_TYPES = ["Washing Machine", "Refrigerator", "Air Conditioner", "Microwave", "Dryer"]
MALAYSIAN_CITIES = ["Kuala Lumpur", "Petaling Jaya", "Subang Jaya", "Shah Alam", "Johor Bahru", "Penang"]
STATUS_CHOICES = ["pending_dispatch", "assigned", "in_progress", "completed", "cancelled"]
STATUS_WEIGHTS = [0.25, 0.20, 0.15, 0.35, 0.05]


def generate_load_dataset(count: int = 20000, test_only: bool = False) -> list[dict]:
    """Generates synthetic repair requests for load testing."""
    env = os.environ.get("ENV", "development").lower()
    if env == "production":
        raise RuntimeError(
            "CRITICAL SAFETY VIOLATION: Load test data generator is strictly prohibited from running in production."
        )

    if not test_only:
        raise ValueError(
            "Safety Check Failed: Must explicitly supply '--test-only' flag to generate load test data."
        )

    print(f"[*] Generating {count} synthetic repair requests for performance benchmarking...")
    records = []
    base_time = datetime.now(timezone.utc) - timedelta(days=90)

    for i in range(count):
        brand = random.choice(APPLIANCE_BRANDS)
        app_type = random.choice(APPLIANCE_TYPES)
        city = random.choice(MALAYSIAN_CITIES)
        status = random.choices(STATUS_CHOICES, weights=STATUS_WEIGHTS)[0]
        created_at = base_time + timedelta(minutes=random.randint(0, 90 * 24 * 60))
        completed_at = (created_at + timedelta(hours=random.randint(2, 48))) if status == "completed" else None

        records.append({
            "id": str(uuid.uuid4()),
            "booking_number": f"CYB-LOAD-{i+1:06d}",
            "customer_id": str(uuid.uuid4()),
            "appliance_brand": brand,
            "appliance_type": app_type,
            "city": city,
            "status": status,
            "created_at": created_at.isoformat(),
            "completed_at": completed_at.isoformat() if completed_at else None,
            "is_synthetic_test_data": True,
        })

    print(f"[✔] Successfully generated {len(records)} test records.")
    return records


def main():
    parser = argparse.ArgumentParser(description="Generate 20,000 synthetic repair tickets for load testing.")
    parser.add_argument("--test-only", action="store_true", required=True, help="Safety acknowledgement flag")
    parser.add_argument("--count", type=int, default=20000, help="Number of records to generate (default: 20000)")
    parser.add_argument("--output", type=str, default="load_test_20k.json", help="Output file path")

    args = parser.parse_args()

    try:
        data = generate_load_dataset(count=args.count, test_only=args.test_only)
        with open(args.output, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
        print(f"[✔] Dataset exported to {args.output}")
    except Exception as exc:
        print(f"[ERROR] Generation aborted: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
