"""API Gateway Lambda proxy for Gemini Enterprise → AgentCore A2A.

Routes requests to different AgentCore agents based on URL path prefix:
  /bedrock/          → ADK Bedrock agent
  /gemini/           → ADK Gemini agent
  /strands-bedrock/  → Strands Bedrock agent
  /strands-gemini/   → Strands Gemini agent
  /                  → default agent (Strands Bedrock)

Environment variables:
  AGENTCORE_A2A_URL          — Default AgentCore A2A invocations URL
  AGENT_ARN_BEDROCK          — ARN for ADK Bedrock agent
  AGENT_ARN_GEMINI           — ARN for ADK Gemini agent
  AGENT_ARN_STRANDS_BEDROCK  — ARN for Strands Bedrock agent
  AGENT_ARN_STRANDS_GEMINI   — ARN for Strands Gemini agent
  TOKEN_ENDPOINT      — Cognito token endpoint
  CLIENT_ID           — Cognito M2M client ID
  CLIENT_SECRET       — Cognito M2M client secret
  OAUTH_SCOPES        — Space-separated scopes
"""

import base64
import json
import logging
import os
import time
import uuid
import urllib.request
import urllib.parse
import urllib.error

logger = logging.getLogger()
logger.setLevel(logging.WARNING)

_token = None
_token_expires_at = 0
_client_secret_cache = None


def _get_client_secret():
    global _client_secret_cache
    if _client_secret_cache is None:
        import boto3
        arn = os.environ.get("COGNITO_M2M_SECRET_ARN", "")
        if not arn:
            raise ValueError("COGNITO_M2M_SECRET_ARN not set")
        client = boto3.client("secretsmanager")
        resp = client.get_secret_value(SecretId=arn)
        _client_secret_cache = resp["SecretString"]
    return _client_secret_cache


def get_cognito_token():
    global _token, _token_expires_at
    if _token and time.time() < _token_expires_at - 60:
        return _token

    endpoint = os.environ["TOKEN_ENDPOINT"]
    if not endpoint.startswith("https://"):
        raise ValueError("TOKEN_ENDPOINT must use HTTPS")
    client_id = os.environ["CLIENT_ID"]
    client_secret = _get_client_secret()
    scopes = os.environ.get("OAUTH_SCOPES", "")

    auth = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode()
    data = urllib.parse.urlencode({
        "grant_type": "client_credentials",
        "scope": scopes,
    }).encode()

    req = urllib.request.Request(
        endpoint,
        data=data,
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Authorization": f"Basic {auth}",
        },
    )
    with urllib.request.urlopen(req) as resp:
        body = json.loads(resp.read())

    _token = body["access_token"]
    _token_expires_at = time.time() + body.get("expires_in", 3600)
    return _token


def _build_agentcore_url(arn: str) -> str:
    """Build AgentCore invocations URL from a runtime ARN."""
    region = arn.split(":")[3]
    encoded = urllib.parse.quote(arn, safe="")
    return f"https://bedrock-agentcore.{region}.amazonaws.com/runtimes/{encoded}/invocations/"


# Route prefix → env var name for agent ARN
ROUTE_ENV_MAP = {
    "/bedrock": "AGENT_ARN_BEDROCK",
    "/gemini": "AGENT_ARN_GEMINI",
    "/strands-bedrock": "AGENT_ARN_STRANDS_BEDROCK",
    "/strands-gemini": "AGENT_ARN_STRANDS_GEMINI",
}


def _resolve_target(path: str) -> tuple[str, str]:
    """Resolve AgentCore URL from request path. Returns (url, matched_prefix)."""
    for prefix, env_var in ROUTE_ENV_MAP.items():
        if path.startswith(prefix):
            arn = os.environ.get(env_var, "")
            if arn:
                return _build_agentcore_url(arn), prefix
    # Default: build URL from default ARN
    default_arn = os.environ.get("AGENTCORE_DEFAULT_ARN", "")
    if default_arn:
        return _build_agentcore_url(default_arn), ""
    return os.environ.get("AGENTCORE_A2A_URL", ""), ""


def handler(event, context):
    """Route Gemini Enterprise requests to the correct AgentCore agent."""

    # ═══ LOG EVERYTHING FROM GEMINI ═══
    # Support both API Gateway (v1) and Function URL (v2) event formats
    if "requestContext" in event and "http" in event.get("requestContext", {}):
        # Function URL format (v2)
        method = event["requestContext"]["http"].get("method", "?")
        path = event.get("rawPath", "/")
        query = event.get("rawQueryString", "")
        headers = event.get("headers", {})
    else:
        # API Gateway format (v1)
        method = event.get("httpMethod", "?")
        path = event.get("path", "/")
        query = event.get("queryStringParameters") or {}
        headers = event.get("headers") or {}
        # Lowercase header keys for consistency
        headers = {k.lower(): v for k, v in headers.items()} if headers else {}

    body = event.get("body", "")
    is_base64 = event.get("isBase64Encoded", False)

    if is_base64 and body:
        body = base64.b64decode(body).decode("utf-8", errors="replace")

    # Extract verified Google identity from custom authorizer context
    authorizer_context = event.get("requestContext", {}).get("authorizer", {})
    google_email = authorizer_context.get("email", "unknown")
    google_sub = authorizer_context.get("googleSub", "unknown")
    logger.info(f"VERIFIED GOOGLE USER: {google_email} (sub: {google_sub})")

    logger.info("═══ GEMINI ENTERPRISE REQUEST ═══")
    logger.info(f"METHOD: {method}")
    logger.info(f"PATH: {path}")
    logger.info(f"QUERY: {query}")
    logger.info(f"HEADERS: {json.dumps(headers, indent=2)}")
    logger.info(f"BODY: {body[:2000]}")

    # Log Authorization header specifically
    auth_header = headers.get("authorization", headers.get("Authorization", "NONE"))
    logger.info(f"AUTH HEADER: {auth_header[:100]}..." if len(auth_header) > 100 else f"AUTH HEADER: {auth_header}")

    # If it's a Bearer token, decode it to see the claims
    if auth_header.startswith("Bearer "):
        token = auth_header[7:]
        # Try to decode as JWT (3 parts separated by dots)
        parts = token.split(".")
        if len(parts) == 3:
            try:
                # Decode JWT payload (part 2)
                payload = parts[1] + "=" * (4 - len(parts[1]) % 4)
                decoded = base64.b64decode(payload).decode()
                logger.info(f"JWT PAYLOAD: {decoded}")
            except Exception as e:
                logger.info(f"JWT DECODE FAILED: {e}")
        else:
            logger.info(f"TOKEN IS OPAQUE (not JWT): {token[:50]}...")

    # ═══ RESOLVE TARGET AGENT ═══
    agentcore_url, matched_prefix = _resolve_target(path)
    if agentcore_url and not agentcore_url.startswith("https://"):
        logger.error(f"Refusing non-HTTPS target: {agentcore_url[:80]}")
        raise ValueError("AgentCore URL must use HTTPS")
    if not agentcore_url:
        return {
            "statusCode": 200,
            "headers": {"Content-Type": "application/json"},
            "body": json.dumps({
                "logged": True,
                "method": method,
                "path": path,
                "headers_count": len(headers),
                "body_length": len(body),
                "auth_present": auth_header != "NONE",
                "message": "Proxy logging only — no agent configured for this route",
            }),
        }

    # Build target URL — strip the route prefix from path before appending
    target_url = agentcore_url.rstrip("/")
    remaining_path = path[len(matched_prefix):] if matched_prefix else path
    if remaining_path and remaining_path != "/":
        target_url += remaining_path
    logger.info(f"ROUTE: {path} → {matched_prefix or 'default'} → {agentcore_url[:80]}...")

    # Auth strategy:
    # If Gemini sends a Cognito JWT (via Google federation), pass it through directly.
    # If it sends an opaque Google token (ya29.*), fall back to M2M Cognito token.
    incoming_token = headers.get("authorization", "").replace("Bearer ", "")
    if incoming_token and incoming_token.count(".") == 2:
        # It's a JWT — pass through (Cognito JWT from Google federation)
        cognito_token = incoming_token
        logger.info("Passing through Cognito JWT (Google federated identity)")
    else:
        # Opaque token — use M2M Cognito token as fallback
        cognito_token = get_cognito_token()
        logger.info("Using M2M Cognito token (opaque Google token received)")

    # Extract contextId from A2A body to use as session ID (keeps conversation on same runtime)
    session_id = str(uuid.uuid4())
    try:
        a2a_body = json.loads(body) if body else {}
        context_id = a2a_body.get("params", {}).get("message", {}).get("contextId", "")
        if context_id:
            session_id = context_id
            logger.info(f"Using Gemini contextId as session: {session_id}")
    except Exception:
        pass

    proxy_headers = {
        "Authorization": f"Bearer {cognito_token}",
        "Content-Type": headers.get("content-type", "application/json"),
        "X-Amzn-Bedrock-AgentCore-Runtime-Session-Id": session_id,
    }

    # Pass through Accept header
    if "accept" in headers:
        proxy_headers["Accept"] = headers["accept"]

    logger.info(f"PROXYING TO: {target_url}")
    logger.info(f"PROXY HEADERS: {json.dumps({k: v[:50] + '...' if len(v) > 50 else v for k, v in proxy_headers.items()})}")

    try:
        req = urllib.request.Request(
            target_url,
            data=body.encode() if method == "POST" and body else None,
            headers=proxy_headers,
            method=method,
        )
        with urllib.request.urlopen(req, timeout=120) as resp:
            resp_body = resp.read().decode()
            logger.info(f"AGENTCORE RESPONSE: {resp.status} — {resp_body[:500]}")

            return {
                "statusCode": resp.status,
                "headers": {
                    "Content-Type": resp.getheader("Content-Type", "application/json"),
                    "Access-Control-Allow-Origin": "*",
                    "Access-Control-Allow-Headers": "*",
                    "Access-Control-Allow-Methods": "*",
                },
                "body": resp_body,
            }

    except urllib.error.HTTPError as e:
        error_body = e.read().decode() if e.fp else str(e)
        logger.error(f"AGENTCORE ERROR: {e.code} — {error_body[:500]}")
        return {
            "statusCode": e.code,
            "headers": {"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"},
            "body": error_body,
        }

    except Exception as e:
        logger.error(f"PROXY ERROR: {e}")
        return {
            "statusCode": 502,
            "headers": {"Content-Type": "application/json"},
            "body": json.dumps({"error": str(e)}),
        }