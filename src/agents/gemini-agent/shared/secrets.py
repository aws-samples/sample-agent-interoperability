"""Fetch secrets from AWS Secrets Manager with module-scope caching."""

import logging
import os
from typing import Optional

import boto3

logger = logging.getLogger(__name__)

_cache: dict[str, str] = {}


def get_secret(arn_env_var: str) -> Optional[str]:
    """Fetch a secret by its ARN (read from env var). Returns None if env var is unset."""
    arn = os.environ.get(arn_env_var, "")
    if not arn:
        return None
    if arn in _cache:
        return _cache[arn]
    client = boto3.client("secretsmanager")
    resp = client.get_secret_value(SecretId=arn)
    value = resp["SecretString"]
    _cache[arn] = value
    logger.info(f"Fetched secret from {arn_env_var}")
    return value
