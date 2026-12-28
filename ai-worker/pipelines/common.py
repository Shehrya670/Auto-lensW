"""
Shared helpers for AutoLens AI Worker:
  - Neon S3-compatible object upload (boto3)
  - HMAC-SHA256 signed webhook delivery back to Node.js backend
"""
import hashlib
import hmac
import json
import os
from typing import Any, Dict, Optional

import httpx

try:
    import boto3
except ImportError:
    boto3 = None


def get_s3_client():
    endpoint = os.getenv("AWS_ENDPOINT_URL_S3")
    key_id = os.getenv("AWS_ACCESS_KEY_ID")
    secret = os.getenv("AWS_SECRET_ACCESS_KEY")
    region = os.getenv("AWS_REGION", "us-east-1")
    if not (boto3 and endpoint and key_id and secret):
        return None
    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=key_id,
        aws_secret_access_key=secret,
        region_name=region,
    )


def upload_bytes_to_s3(key: str, data: bytes, content_type: str, cache_control: Optional[str] = None) -> Dict[str, Any]:
    bucket = os.getenv("AWS_S3_BUCKET", "autolens-media")
    public_base = (os.getenv("S3_PUBLIC_BASE_URL") or "").rstrip("/")
    endpoint = (os.getenv("AWS_ENDPOINT_URL_S3") or "").rstrip("/")

    client = get_s3_client()
    if client is None:
        url = f"{public_base}/{key}" if public_base else f"{endpoint}/{bucket}/{key}" if endpoint else f"/{key}"
        return {"stored": False, "provider": "local_fallback", "key": key, "url": url}

    extra: Dict[str, Any] = {"ContentType": content_type}
    if cache_control:
        extra["CacheControl"] = cache_control

    client.put_object(Bucket=bucket, Key=key, Body=data, **extra)
    url = f"{public_base}/{key}" if public_base else f"{endpoint}/{bucket}/{key}"
    return {"stored": True, "provider": "neon_s3", "bucket": bucket, "key": key, "url": url}


def sign_webhook_body(raw_body: bytes, secret: str) -> str:
    digest = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


async def post_signed_callback(callback_url: Optional[str], payload: Dict[str, Any]) -> bool:
    if not callback_url:
        return False
    secret = os.getenv("AI_WORKER_WEBHOOK_SECRET", "")
    if not secret:
        return False

    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "X-AutoLens-Signature": sign_webhook_body(raw, secret),
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(callback_url, content=raw, headers=headers)
        resp.raise_for_status()
    return True
