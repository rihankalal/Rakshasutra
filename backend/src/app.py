"""Rakshasutra API: report kite zones, list active zones, vote on a zone."""
import hashlib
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
rekognition = boto3.client("rekognition", region_name=REGION)

ZONE_TTL_S = 3 * 60 * 60        # a zone lives 3 h after its latest report
MERGE_RADIUS_M = 150            # reports this close join the same zone
SPAM_WINDOW_S = 5 * 60          # one report per device per zone every 5 min
CLEARED_TO_HIDE = 2             # "cleared" votes that hide a zone
PUNE_BOUNDS = (18.0, 19.3, 73.3, 75.0)  # lat_min, lat_max, lng_min, lng_max
TYPES = {"kite", "string"}
NETWORK_WINDOW_S = 10 * 60      # spam limit per network: a phone can invent ids, not networks
NETWORK_MAX = 30                # reports and photo uploads; high because mobile networks are shared
PHOTO_WEIGHT = 2                # a report with a photo counts as 2
PHOTO_MAX_BYTES = 2_000_000
PHOTO_MIN_CONFIDENCE = 60       # Rekognition moderation labels above this block a photo
CELL_LAT, CELL_LNG = 0.00135, 0.00142  # about 150 m in Pune: one new zone per cell and type
PHOTO_KEY = re.compile(r"^photos/[0-9a-f]{32}\.jpg$")


def handler(event, _context):
    route = event["routeKey"]
    try:
        body = json.loads(event.get("body") or "{}")
        if route == "GET /zones":
            return reply(200, {"zones": active_zones()})
        if route in ("POST /reports", "POST /photos"):
            if not network_may_post(event["requestContext"]["http"]["sourceIp"]):
                return reply(429, {"error": "Too many reports from this network. Try again in a few minutes."})
            return add_report(body) if route == "POST /reports" else photo_upload_url()
        if route == "POST /zones/{id}/vote":
            return vote(event["pathParameters"]["id"], body, event["requestContext"]["http"]["sourceIp"])
        return reply(404, {"error": "Not found"})
    except (ValueError, KeyError, TypeError) as err:
        return reply(400, {"error": f"Bad request: {err}"})


def reply(status, data):
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json"},
        "body": json.dumps(data, default=lambda d: int(d) if d % 1 == 0 else float(d)),
    }


def network_may_post(ip):
    """Count this network's posts in the current 10 minutes. Only a hash of the address is kept."""
    now = int(time.time())
    window = now // NETWORK_WINDOW_S
    key = "limit-" + hashlib.sha256(f"{window}:{ip}".encode()).hexdigest()[:16]
    try:
        table.update_item(
            Key={"id": key},
            UpdateExpression="ADD hits :one SET expires_at = :exp",
            ConditionExpression="attribute_not_exists(hits) OR hits < :max",
            ExpressionAttributeValues={":one": 1, ":max": NETWORK_MAX, ":exp": (window + 1) * NETWORK_WINDOW_S},
        )
    except table.meta.client.exceptions.ConditionalCheckFailedException:
        return False
    return True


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
    items, kwargs = [], {"ConsistentRead": True}
    while True:
        page = table.scan(**kwargs)
        items += [i for i in page["Items"] if "type" in i and i["expires_at"] > now]  # not the limit counters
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


def checked_photo(key):
    """A copy of the photo that passed Rekognition moderation, else None.

    The copy has a new key, so the phone's upload link cannot swap the picture after the check.
    """
    copy = f"checked/{uuid.uuid4().hex}.jpg"
    try:
        s3.copy_object(Bucket=BUCKET, Key=copy, CopySource={"Bucket": BUCKET, "Key": key})
        found = rekognition.detect_moderation_labels(
            Image={"S3Object": {"Bucket": BUCKET, "Name": copy}}, MinConfidence=PHOTO_MIN_CONFIDENCE
        )["ModerationLabels"]
    except ClientError as err:
        print(f"photo not checked: {err}")  # never publish a picture that was not checked
        return None
    return None if found else copy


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
    uploaded = photo_key_of(body)
    photo = checked_photo(uploaded) if uploaded else None
    response = save_report(lat, lng, kind, device, photo)
    if uploaded and not photo:
        data = json.loads(response["body"])
        return reply(response["statusCode"], {**data, "photo_rejected": True})
    return response


def save_report(lat, lng, kind, device, photo, retried=False):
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
        # a new report means it is still there, so earlier "cleared" votes no longer count
        update = ("SET #c = #c + :w, reporters.#d = :now, updated_at = :now, expires_at = :exp, "
                  "cleared = :zero, voters = :none")
        values = {":w": weight, ":now": now, ":exp": now + ZONE_TTL_S, ":zero": 0, ":none": {}}
        if photo:
            update += ", photo_key = :p"
            values[":p"] = photo
        update += " REMOVE clear_nets"
        zone = table.update_item(
            Key={"id": zone["id"]},
            UpdateExpression=update,
            ExpressionAttributeNames={"#c": "count", "#d": device},
            ExpressionAttributeValues=values,
            ReturnValues="ALL_NEW",
        )["Attributes"]
        return reply(200, {"zone": public(zone), "merged": True})

    zone = {
        "id": uuid.uuid4().hex[:12] if retried else cell_id(kind, lat, lng),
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
    try:
        table.put_item(
            Item=zone,
            ConditionExpression="attribute_not_exists(id) OR expires_at <= :now OR cleared >= :hide",
            ExpressionAttributeValues={":now": now, ":hide": CLEARED_TO_HIDE},
        )
    except table.meta.client.exceptions.ConditionalCheckFailedException:
        # someone reported this spot at the same moment: look again, and join their zone
        return save_report(lat, lng, kind, device, photo, retried=True)
    return reply(201, {"zone": public(zone), "merged": False})


def cell_id(kind, lat, lng):
    """The same id for two first reports of one spot, so only one of them can create the zone."""
    cell = f"{kind}:{math.floor(lat / CELL_LAT)}:{math.floor(lng / CELL_LNG)}"
    return hashlib.sha256(cell.encode()).hexdigest()[:12]


def vote(zone_id, body, ip):
    choice, device = body["vote"], str(body["device_id"])[:64]
    if choice not in ("active", "cleared") or not device:
        raise ValueError("vote must be active or cleared, device_id required")
    now = int(time.time())
    condition = "attribute_exists(id) AND expires_at > :now AND attribute_not_exists(voters.#d)"
    names, values = {"#d": device}, {":one": 1, ":v": choice, ":now": now}
    if choice == "active":
        names["#f"] = "count"
        update = ("SET #f = #f + :one, voters.#d = :v, updated_at = :now, expires_at = :exp, "
                  "cleared = :zero REMOVE clear_nets")
        values.update({":exp": now + ZONE_TTL_S, ":zero": 0})
    else:
        # a phone can invent new device ids, so two "cleared" votes must also come from two networks
        net = hashlib.sha256(f"{zone_id}:{ip}".encode()).hexdigest()[:16]
        names["#f"] = "cleared"
        update = "SET #f = #f + :one, voters.#d = :v ADD clear_nets :nets"
        condition += " AND NOT contains(clear_nets, :net)"
        values.update({":net": net, ":nets": {net}})
    try:
        zone = table.update_item(
            Key={"id": zone_id},
            UpdateExpression=update,
            ConditionExpression=condition,
            ExpressionAttributeNames=names,
            ExpressionAttributeValues=values,
            ReturnValues="ALL_NEW",
        )["Attributes"]
    except table.meta.client.exceptions.ConditionalCheckFailedException:
        return reply(409, {"error": "Zone is gone or your vote is already counted."})
    return reply(200, {"zone": public(zone)})
