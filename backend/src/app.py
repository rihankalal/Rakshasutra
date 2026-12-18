"""Rakshasutra API: report kite zones, list active zones, vote on a zone."""
import json
import math
import os
import re
import time
import uuid
from decimal import Decimal

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

table = boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])
REGION = os.environ.get("AWS_REGION", "ap-south-1")
s3 = boto3.client(
    "s3", endpoint_url=f"https://s3.{REGION}.amazonaws.com", config=Config(signature_version="s3v4")
)
BUCKET = os.environ["BUCKET_NAME"]

ZONE_TTL_S = 3 * 60 * 60        # a zone lives 3 h after its latest report
MERGE_RADIUS_M = 150            # reports this close join the same zone
SPAM_WINDOW_S = 5 * 60          # one report per device per zone every 5 min
CLEARED_TO_HIDE = 2             # "cleared" votes that hide a zone
PUNE_BOUNDS = (18.0, 19.3, 73.3, 75.0)  # lat_min, lat_max, lng_min, lng_max
TYPES = {"kite", "string"}
PHOTO_WEIGHT = 2                # a report with a photo counts as 2
PHOTO_MAX_BYTES = 2_000_000
PHOTO_KEY = re.compile(r"^photos/[0-9a-f]{32}\.jpg$")


def handler(event, _context):
    route = event["routeKey"]
    try:
        body = json.loads(event.get("body") or "{}")
        if route == "GET /zones":
            return reply(200, {"zones": active_zones()})
        if route == "POST /reports":
            return add_report(body)
        if route == "POST /photos":
            return photo_upload_url()
        if route == "POST /zones/{id}/vote":
            return vote(event["pathParameters"]["id"], body)
        return reply(404, {"error": "Not found"})
    except (ValueError, KeyError, TypeError) as err:
        return reply(400, {"error": f"Bad request: {err}"})


def reply(status, data):
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json"},
        "body": json.dumps(data, default=lambda d: int(d) if d % 1 == 0 else float(d)),
    }


def distance_m(lat1, lng1, lat2, lng2):
    """Haversine distance in metres."""
    r = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def scan_live():
    """All zones that have not expired (TTL deletion can lag by hours)."""
    now = int(time.time())
    items, kwargs = [], {}
    while True:
        page = table.scan(**kwargs)
        items += [i for i in page["Items"] if i["expires_at"] > now]
        if "LastEvaluatedKey" not in page:
            return items
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def public(zone):
    keys = ("id", "type", "lat", "lng", "count", "cleared", "updated_at", "expires_at", "demo")
    out = {k: zone[k] for k in keys if k in zone}
    if zone.get("photo_key"):
        out["photo_url"] = s3.generate_presigned_url(
            "get_object", Params={"Bucket": BUCKET, "Key": zone["photo_key"]}, ExpiresIn=3600
        )
    return out


def photo_upload_url():
    """A short-lived URL the phone PUTs one JPEG to; the key then goes in the report."""
    key = f"photos/{uuid.uuid4().hex}.jpg"
    post = s3.generate_presigned_post(
        BUCKET, key,
        Fields={"Content-Type": "image/jpeg"},
        Conditions=[{"Content-Type": "image/jpeg"}, ["content-length-range", 1, PHOTO_MAX_BYTES]],
        ExpiresIn=300,
    )
    return reply(200, {"key": key, "url": post["url"], "fields": post["fields"]})


def photo_key_of(body):
    """The uploaded photo's key if it is valid and really in the bucket, else None."""
    key = body.get("photo_key")
    if not key:
        return None
    if not PHOTO_KEY.match(str(key)):
        raise ValueError("bad photo_key")
    try:
        s3.head_object(Bucket=BUCKET, Key=key)
    except ClientError:
        raise ValueError("photo not uploaded")
    return key


def active_zones():
    return [public(z) for z in scan_live() if z["cleared"] < CLEARED_TO_HIDE]


def parse_report(body):
    lat, lng = float(body["lat"]), float(body["lng"])
    kind, device = body["type"], str(body["device_id"])[:64]
    lat_min, lat_max, lng_min, lng_max = PUNE_BOUNDS
    if not (lat_min <= lat <= lat_max and lng_min <= lng <= lng_max):
        raise ValueError("location must be in the Pune area")
    if kind not in TYPES or not device:
        raise ValueError("type must be kite or string, device_id required")
    return lat, lng, kind, device


def add_report(body):
    lat, lng, kind, device = parse_report(body)
    photo = photo_key_of(body)
    weight = PHOTO_WEIGHT if photo else 1
    now = int(time.time())
    nearby = [
        z for z in scan_live()
        if z["type"] == kind and z["cleared"] < CLEARED_TO_HIDE
        and distance_m(lat, lng, float(z["lat"]), float(z["lng"])) <= MERGE_RADIUS_M
    ]
    if nearby:
        zone = min(nearby, key=lambda z: distance_m(lat, lng, float(z["lat"]), float(z["lng"])))
        if now - zone["reporters"].get(device, 0) < SPAM_WINDOW_S:
            return reply(429, {"error": "You already reported this spot. Try again in a few minutes."})
        update = "SET #c = #c + :w, reporters.#d = :now, updated_at = :now, expires_at = :exp"
        values = {":w": weight, ":now": now, ":exp": now + ZONE_TTL_S}
        if photo:
            update += ", photo_key = :p"
            values[":p"] = photo
        zone = table.update_item(
            Key={"id": zone["id"]},
            UpdateExpression=update,
            ExpressionAttributeNames={"#c": "count", "#d": device},
            ExpressionAttributeValues=values,
            ReturnValues="ALL_NEW",
        )["Attributes"]
        return reply(200, {"zone": public(zone), "merged": True})

    zone = {
        "id": uuid.uuid4().hex[:12],
        "type": kind,
        "lat": Decimal(str(round(lat, 6))),
        "lng": Decimal(str(round(lng, 6))),
        "count": weight,
        "cleared": 0,
        "reporters": {device: now},
        "voters": {},
        "updated_at": now,
        "expires_at": now + ZONE_TTL_S,
        **({"photo_key": photo} if photo else {}),
    }
    table.put_item(Item=zone)
    return reply(201, {"zone": public(zone), "merged": False})


def vote(zone_id, body):
    choice, device = body["vote"], str(body["device_id"])[:64]
    if choice not in ("active", "cleared") or not device:
        raise ValueError("vote must be active or cleared, device_id required")
    now = int(time.time())
    field = "count" if choice == "active" else "cleared"
    update = "SET #f = #f + :one, voters.#d = :v"
    values = {":one": 1, ":v": choice, ":now": now}
    if choice == "active":
        update += ", updated_at = :now, expires_at = :exp"
        values[":exp"] = now + ZONE_TTL_S
    try:
        zone = table.update_item(
            Key={"id": zone_id},
            UpdateExpression=update,
            ConditionExpression="attribute_exists(id) AND expires_at > :now AND attribute_not_exists(voters.#d)",
            ExpressionAttributeNames={"#f": field, "#d": device},
            ExpressionAttributeValues=values,
            ReturnValues="ALL_NEW",
        )["Attributes"]
    except table.meta.client.exceptions.ConditionalCheckFailedException:
        return reply(409, {"error": "Zone is gone or you already voted on it."})
    return reply(200, {"zone": public(zone)})
