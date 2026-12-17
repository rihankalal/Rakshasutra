"""Put sample kite zones in the table for the demo. Every zone is marked demo=True.

Ids are fixed (demo-0 ... demo-4), so running it again resets the same zones
(counts, votes, expiry) instead of adding duplicates.

Usage: python seed_demo.py <table-name> [hours-to-live]
"""
import sys
import time
from decimal import Decimal

import boto3

# (type, lat, lng, count) - spots around central Pune
ZONES = [
    ("kite", "18.5195", "73.8553", 5),    # Shaniwar Wada
    ("kite", "18.5167", "73.8411", 2),    # Deccan
    ("kite", "18.5074", "73.8077", 1),    # Kothrud
    ("kite", "18.5018", "73.8636", 3),    # Swargate
    ("string", "18.4885", "73.8400", 1),  # Sinhagad Road
]


def main(table_name: str, hours: float) -> None:
    table = boto3.resource("dynamodb", region_name="ap-south-1").Table(table_name)
    now = int(time.time())
    for i, (kind, lat, lng, count) in enumerate(ZONES):
        table.put_item(Item={
            "id": f"demo-{i}", "type": kind, "lat": Decimal(lat), "lng": Decimal(lng),
            "count": count, "cleared": 0, "reporters": {}, "voters": {}, "demo": True,
            "updated_at": now, "expires_at": now + int(hours * 3600),
        })
    print(f"Added {len(ZONES)} demo zones, live for {hours} h")


if __name__ == "__main__":
    main(sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 12)
