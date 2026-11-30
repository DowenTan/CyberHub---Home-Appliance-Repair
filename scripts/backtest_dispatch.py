"""Backtest script comparing Smart Dispatch recommendations against historically assigned technicians."""

import asyncio
import os
import sys
from pathlib import Path

# Add project root to sys.path
root_dir = str(Path(__file__).resolve().parent.parent)
if root_dir not in sys.path:
    sys.path.insert(0, root_dir)

from backend.dispatch.engine import DispatchEngine


# Sample historical seeded orders with known assigned technicians
HISTORICAL_CASES = [
    {
        "id": "ORD-882",
        "booking_number": "ORD-882",
        "appliance_name": "LG Washing Machine",
        "appliance_category": "laundry",
        "city_zone": "Ampang Jaya",
        "urgency": "normal",
        "historical_tech_code": "T-102",  # Elena Tan (Laundry specialist)
    },
    {
        "id": "ORD-883",
        "booking_number": "ORD-883",
        "appliance_name": "Panasonic AC (1.5HP)",
        "appliance_category": "cooling",
        "city_zone": "Cheras",
        "urgency": "high",
        "historical_tech_code": "T-101",  # Satou Kenji (HVAC specialist)
    },
    {
        "id": "ORD-884",
        "booking_number": "ORD-884",
        "appliance_name": "Samsung Refrigerator",
        "appliance_category": "refrigeration",
        "city_zone": "Setapak",
        "urgency": "normal",
        "historical_tech_code": "T-104",  # Siti Nurhaliza
    },
    {
        "id": "ORD-885",
        "booking_number": "ORD-885",
        "appliance_name": "Daikin Inverter AC",
        "appliance_category": "cooling",
        "city_zone": "Bukit Bintang",
        "urgency": "emergency",
        "historical_tech_code": "T-101",  # Satou Kenji (HVAC specialist)
    },
]


def run_backtest():
    print("=" * 60)
    print("CYBERHUB SMART DISPATCH: HISTORICAL BACKTEST HARNESS")
    print("=" * 60)

    engine = DispatchEngine(db_client=False)
    total_cases = len(HISTORICAL_CASES)
    top1_hits = 0
    top3_hits = 0

    print(f"\nEvaluating {total_cases} historical service cases...\n")

    for case in HISTORICAL_CASES:
        res = engine.recommend(case["booking_number"], limit=3)
        codes = [c.employee_code for c in res.candidates]
        hist_code = case["historical_tech_code"]

        is_top1 = len(codes) > 0 and codes[0] == hist_code
        is_top3 = hist_code in codes

        if is_top1:
            top1_hits += 1
        if is_top3:
            top3_hits += 1

        print(f"Order {case['booking_number']} [{case['appliance_category']} | {case['urgency']}]:")
        print(f"  Historical Tech : {hist_code}")
        print(f"  Recommended Top : {codes}")
        if res.candidates:
            top = res.candidates[0]
            print(f"  Top Candidate   : {top.full_name} ({top.employee_code}) - Score: {top.score:.2f}")
            print(f"  Explanation     : {top.explanation}")
        print("-" * 50)

    top1_rate = (top1_hits / total_cases) * 100
    top3_rate = (top3_hits / total_cases) * 100

    print("\nBACKTEST SUMMARY RESULTS:")
    print(f"  Total Cases Evaluated : {total_cases}")
    print(f"  Top-1 Recommendation Hit Rate : {top1_rate:.1f}% ({top1_hits}/{total_cases})")
    print(f"  Top-3 Candidate Recall Rate   : {top3_rate:.1f}% ({top3_hits}/{total_cases})")
    print("=" * 60)


if __name__ == "__main__":
    run_backtest()
