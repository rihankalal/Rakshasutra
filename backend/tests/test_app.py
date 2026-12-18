"""Tests for the Rakshasutra API, run against in-memory DynamoDB and S3 (moto).

Run from backend/:  pip install -r requirements-dev.txt; python -m pytest
"""
import importlib
import json
import os
import sys
from pathlib import Path

import boto3
import pytest
from moto import mock_aws

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

SHANIWAR_WADA = (18.5195, 73.8553)


@pytest.fixture
def app():
    os.environ.update(
        TABLE_NAME="zones", BUCKET_NAME="photos", AWS_REGION="ap-south-1",
        AWS_DEFAULT_REGION="ap-south-1", AWS_ACCESS_KEY_ID="test", AWS_SECRET_ACCESS_KEY="test",
    )
    with mock_aws():
        boto3.client("dynamodb").create_table(
            TableName="zones", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "id", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "id", "AttributeType": "S"}],
        )
        boto3.client("s3").create_bucket(
            Bucket="photos", CreateBucketConfiguration={"LocationConstraint": "ap-south-1"}
        )
        import app as module
        yield importlib.reload(module)


def call(app, route, body=None, zone_id=None):
    event = {"routeKey": route, "body": json.dumps(body) if body is not None else None}
    if zone_id:
        event["pathParameters"] = {"id": zone_id}
    res = app.handler(event, None)
    return res["statusCode"], json.loads(res["body"])


def report(app, device="phone-1", kind="kite", at=SHANIWAR_WADA, **extra):
    return call(app, "POST /reports", {"lat": at[0], "lng": at[1], "type": kind, "device_id": device, **extra})


def zones(app):
    return call(app, "GET /zones")[1]["zones"]


def test_first_report_creates_a_zone(app):
    status, data = report(app)
    assert status == 201 and data["merged"] is False
    assert data["zone"]["count"] == 1
    [zone] = zones(app)
    assert zone["type"] == "kite"
    assert zone["expires_at"] - zone["updated_at"] == 3 * 3600


def test_nearby_report_of_same_type_merges(app):
    report(app, "phone-1")
    status, data = report(app, "phone-2", at=(18.5200, 73.8556))  # about 65 m away
    assert status == 200 and data["merged"] is True
    assert data["zone"]["count"] == 2
    assert len(zones(app)) == 1


def test_far_report_or_other_type_makes_a_new_zone(app):
    report(app, "phone-1")
    report(app, "phone-2", at=(18.5230, 73.8553))  # about 390 m away
    report(app, "phone-3", kind="string")          # same spot, other type
    assert len(zones(app)) == 3


def test_same_device_cannot_report_same_zone_twice_quickly(app):
    report(app, "phone-1")
    status, _ = report(app, "phone-1")
    assert status == 429
    assert zones(app)[0]["count"] == 1


@pytest.mark.parametrize("body", [
    {"lat": 19.076, "lng": 72.8777, "type": "kite", "device_id": "x"},    # Mumbai
    {"lat": 18.52, "lng": 73.85, "type": "balloon", "device_id": "x"},
    {"lat": 18.52, "lng": 73.85, "type": "kite", "device_id": ""},
    {"lat": "abc", "lng": 73.85, "type": "kite", "device_id": "x"},
    {"lng": 73.85, "type": "kite", "device_id": "x"},
])
def test_bad_reports_are_rejected(app, body):
    status, data = call(app, "POST /reports", body)
    assert status == 400 and "error" in data
    assert zones(app) == []


def test_two_cleared_votes_hide_a_zone(app):
    zone_id = report(app)[1]["zone"]["id"]
    assert call(app, "POST /zones/{id}/vote", {"vote": "cleared", "device_id": "a"}, zone_id)[0] == 200
    assert len(zones(app)) == 1
    assert call(app, "POST /zones/{id}/vote", {"vote": "cleared", "device_id": "b"}, zone_id)[0] == 200
    assert zones(app) == []


def test_active_vote_adds_count_and_one_vote_per_device(app):
    zone_id = report(app)[1]["zone"]["id"]
    status, data = call(app, "POST /zones/{id}/vote", {"vote": "active", "device_id": "a"}, zone_id)
    assert status == 200 and data["zone"]["count"] == 2
    status, _ = call(app, "POST /zones/{id}/vote", {"vote": "active", "device_id": "a"}, zone_id)
    assert status == 409


def test_vote_on_missing_zone_is_409(app):
    status, _ = call(app, "POST /zones/{id}/vote", {"vote": "active", "device_id": "a"}, "nope")
    assert status == 409


def test_expired_zones_are_not_listed(app):
    zone_id = report(app)[1]["zone"]["id"]
    app.table.update_item(Key={"id": zone_id}, UpdateExpression="SET expires_at = :e",
                          ExpressionAttributeValues={":e": 1})
    assert zones(app) == []


def test_report_with_photo_counts_double_and_returns_photo_url(app):
    status, upload = call(app, "POST /photos")
    assert status == 200 and app.PHOTO_KEY.match(upload["key"])
    boto3.client("s3").put_object(Bucket="photos", Key=upload["key"], Body=b"jpeg")
    status, data = report(app, photo_key=upload["key"])
    assert status == 201
    assert data["zone"]["count"] == 2
    assert "photo_url" in data["zone"]


def test_photo_key_must_be_uploaded_and_well_formed(app):
    assert report(app, photo_key="photos/" + "a" * 32 + ".jpg")[0] == 400  # not in bucket
    assert report(app, photo_key="../secret.txt")[0] == 400


def test_unknown_route_is_404(app):
    assert call(app, "DELETE /zones")[0] == 404
