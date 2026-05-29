"""Custom API Gateway authorizer — validates Cognito JWTs (RS256+JWKS) and Google OAuth tokens.

Handles two token types from Gemini Enterprise:
1. Cognito JWT (from Google federation) — verified via JWKS
2. Opaque Google access token (ya29.*) — validated via Google tokeninfo
"""

import json
import logging
import os
import urllib.request
import urllib.error

import jwt
from jwt import PyJWKClient

logger = logging.getLogger()
logger.setLevel(logging.INFO)

GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"

# Cognito JWKS client — initialized lazily on first request
_jwks_client = None


def _get_jwks_client():
    """Lazily initialize the Cognito JWKS client (cached across invocations)."""
    global _jwks_client
    if _jwks_client is None:
        region = os.environ.get("COGNITO_REGION", "eu-west-1")
        pool_id = os.environ.get("COGNITO_USER_POOL_ID", "")
        jwks_url = f"https://cognito-idp.{region}.amazonaws.com/{pool_id}/.well-known/jwks.json"
        _jwks_client = PyJWKClient(jwks_url, cache_keys=True)
    return _jwks_client


def _verify_cognito_jwt(token):
    """Verify a Cognito JWT using JWKS. Returns decoded claims or None."""
    try:
        client = _get_jwks_client()
        signing_key = client.get_signing_key_from_jwt(token)

        region = os.environ.get("COGNITO_REGION", "eu-west-1")
        pool_id = os.environ.get("COGNITO_USER_POOL_ID", "")
        issuer = f"https://cognito-idp.{region}.amazonaws.com/{pool_id}"
        allowed_clients = os.environ.get("COGNITO_ALLOWED_CLIENT_IDS", "").split(",")

        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            issuer=issuer,
            options={"require": ["exp", "iss", "sub"]},
        )
        # Validate client_id (Cognito access tokens use "client_id", not "aud")
        token_client = claims.get("client_id", claims.get("aud", ""))
        if token_client not in allowed_clients:
            logger.info(f"JWT client_id {token_client} not in allowed list")
            return None
        return claims
    except jwt.InvalidTokenError as e:
        logger.info(f"Cognito JWT verification failed: {e}")
        return None
    except Exception as e:
        logger.warning(f"JWKS error: {e}")
        return None


def _allow(method_arn, email, sub, token_type, extra_context=None):
    """Build allow policy with identity context."""
    arn_parts = method_arn.split(":")
    region = arn_parts[3]
    account_id = arn_parts[4]
    api_parts = arn_parts[5].split("/")

    ctx = {"email": email, "sub": sub, "tokenType": token_type}
    if extra_context:
        ctx.update(extra_context)

    return {
        "principalId": email or sub,
        "policyDocument": {
            "Version": "2012-10-17",
            "Statement": [{
                "Action": "execute-api:Invoke",
                "Effect": "Allow",
                "Resource": f"arn:aws:execute-api:{region}:{account_id}:{api_parts[0]}/{api_parts[1]}/*",
            }],
        },
        "context": ctx,
    }


def handler(event, context):
    """API Gateway TOKEN authorizer."""
    token = event.get("authorizationToken", "")
    method_arn = event.get("methodArn", "")

    if not token.startswith("Bearer "):
        logger.info("No Bearer token")
        raise Exception("Unauthorized")

    bearer = token[7:]

    # Try 1: Cognito JWT — verify signature via JWKS
    if bearer.count(".") == 2:
        claims = _verify_cognito_jwt(bearer)
        if claims:
            email = claims.get("email", claims.get("cognito:username", "unknown"))
            sub = claims.get("sub", "unknown")
            issuer = claims.get("iss", "unknown")
            logger.info(f"Cognito JWT verified: email={email}, sub={sub}")
            return _allow(method_arn, email, sub, "cognito_jwt", {
                "issuer": issuer,
                "cognitoUsername": claims.get("cognito:username", ""),
            })

    # Try 2: Opaque Google token — validate via tokeninfo
    try:
        url = f"{GOOGLE_TOKENINFO_URL}?access_token={bearer}"
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=5) as resp:
            info = json.loads(resp.read())

        email = info.get("email", "unknown")
        sub = info.get("sub", "unknown")
        logger.info(f"Google token valid: email={email}, sub={sub}")
        return _allow(method_arn, email, sub, "google_access_token")

    except Exception as e:
        logger.error(f"All token validation failed: {e}")
        raise Exception("Unauthorized")
