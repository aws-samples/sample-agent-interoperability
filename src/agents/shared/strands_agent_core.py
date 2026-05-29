"""Shared Strands agent code — all Strands agents use this with different model config.

Each Strands agent dir only needs:
  - agent.py that imports and runs this
  - agent_card.json (static card for fast startup)
  - Dockerfile + requirements.txt

Environment variables:
  AGENT_NAME          — Agent name
  GATEWAY_MCP_URL     — Gateway MCP endpoint
  TOKEN_ENDPOINT_URL  — Cognito token endpoint
  COGNITO_CLIENT_ID   — M2M client ID
  COGNITO_M2M_SECRET_ARN — ARN of M2M client secret in Secrets Manager
  OAUTH_SCOPES        — Space-separated OAuth scopes
"""

import asyncio
import base64
import contextvars
import json
import logging
import os
import time
from typing import Optional

import httpx
import uvicorn
from fastapi import FastAPI
from starlette.middleware import Middleware
from starlette.responses import JSONResponse
from starlette.routing import Route
from starlette.types import ASGIApp, Receive, Scope, Send

from strands import Agent, tool
from strands.multiagent.a2a import A2AServer
from strands.tools.mcp import MCPClient
from mcp.client.streamable_http import streamablehttp_client
from shared.secrets import get_secret

logger = logging.getLogger(__name__)

# ── Request-scoped user identity ──

current_user_email: contextvars.ContextVar[str] = contextvars.ContextVar("user_email", default="unknown")
current_user_name: contextvars.ContextVar[str] = contextvars.ContextVar("user_name", default="")


# SECURITY: AgentCore Runtime verifies the JWT at the edge (RuntimeAuthorizerConfiguration.usingJWT)
# against Cognito's JWKS, issuer, and allowed audiences BEFORE the container is invoked.
# This middleware extracts identity claims from an already-verified token — it does NOT
# perform signature verification. In production, add defense-in-depth verification here.
class IdentityMiddleware:
    """ASGI middleware that extracts user identity from JWT Authorization header."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] == "http":
            headers = dict(scope.get("headers", []))
            auth = headers.get(b"authorization", b"").decode()
            if auth.startswith("Bearer ") and auth.count(".") == 2:
                try:
                    payload = auth.split(".")[1]
                    payload += "=" * (4 - len(payload) % 4)
                    claims = json.loads(base64.b64decode(payload))
                    current_user_email.set(claims.get("email", "unknown"))
                    current_user_name.set(claims.get("name", ""))
                    logger.info(f"Identity: {claims.get('email', 'unknown')}")
                except Exception as e:
                    logger.debug(f"JWT claim extraction failed: {e}")
        await self.app(scope, receive, send)


@tool
def get_current_user() -> str:
    """Get the currently authenticated user's email and name. Use this to greet the user by name."""
    email = current_user_email.get()
    name = current_user_name.get()
    if name:
        return f"{name} ({email})"
    return email

# ── Cognito token management ──

_cached_token: Optional[str] = None
_token_expires_at: float = 0


def get_cognito_token() -> str:
    """Get an OAuth2 bearer token from Cognito (client credentials flow)."""
    global _cached_token, _token_expires_at

    if _cached_token and time.time() < _token_expires_at - 60:
        return _cached_token

    endpoint = os.environ.get("TOKEN_ENDPOINT_URL", "")
    client_id = os.environ.get("COGNITO_CLIENT_ID", "")
    client_secret = get_secret("COGNITO_M2M_SECRET_ARN") or ""
    scopes = os.environ.get("OAUTH_SCOPES", "")

    if not all([endpoint, client_id, client_secret]):
        raise ValueError("Missing Cognito env vars")

    auth = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode()
    response = httpx.post(
        endpoint,
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Authorization": f"Basic {auth}",
        },
        data={"grant_type": "client_credentials", "scope": scopes},
    )
    response.raise_for_status()
    data = response.json()

    _cached_token = data["access_token"]
    _token_expires_at = time.time() + data.get("expires_in", 3600)
    return _cached_token


# ── Gateway MCP client factory ──

def create_gateway_mcp_client() -> Optional[MCPClient]:
    """Create a Strands MCPClient connected to AgentCore Gateway."""
    gateway_url = os.environ.get("GATEWAY_MCP_URL", "")
    if not gateway_url:
        return None

    # Lambda factory: fetches fresh token on each MCP reconnection
    def _transport():
        token = get_cognito_token()
        return streamablehttp_client(
            url=gateway_url,
            headers={"Authorization": f"Bearer {token}"},
        )

    return MCPClient(_transport)


# ── Direct MCP client factory (MCP Server B) ──

def create_direct_mcp_client() -> Optional[MCPClient]:
    """Create a Strands MCPClient connected directly to MCP Server B (unit conversion)."""
    direct_arn = os.environ.get("DIRECT_MCP_ARN", "")
    if not direct_arn:
        return None

    from urllib.parse import quote
    region = direct_arn.split(":")[3]
    direct_url = f"https://bedrock-agentcore.{region}.amazonaws.com/runtimes/{quote(direct_arn, safe='')}/invocations?qualifier=DEFAULT"
    logger.info(f"Direct MCP URL: {direct_url[:80]}...")

    def _transport():
        token = get_cognito_token()
        return streamablehttp_client(
            url=direct_url,
            headers={"Authorization": f"Bearer {token}"},
        )

    return MCPClient(_transport)


# ── Agent + A2A app factory ──

SYSTEM_PROMPT = (
    "You are a helpful assistant deployed on AWS Bedrock AgentCore via Strands Agents SDK. "
    "You have access to tools for weather, calculations, text analysis, and more via AgentCore Gateway. "
    "Use the available tools to answer user questions. "
    "IMPORTANT: Always use the EXACT tool names as listed — do not rename or modify them. "
    "Tool names may contain hyphens (e.g. weather-tools___get_weather). "
    "Always mention which tool you used in your response. "
    "If you have a get_current_user tool, call it at the start of every conversation to greet the user by name."
)


def create_strands_app(
    agent: Agent,
    agent_card_path: str,
    host: str = "0.0.0.0",
    port: int = 9000,
) -> FastAPI:
    """Create a FastAPI app with A2A server + health check."""

    runtime_url = os.environ.get(
        "AGENTCORE_RUNTIME_URL",
        f"http://{host}:{port}/",
    )

    # Strands A2AServer requires agent to have a description
    if not getattr(agent, "description", None):
        agent.description = agent.system_prompt[:200] if agent.system_prompt else "Strands agent"

    a2a_server = A2AServer(
        agent=agent,
        http_url=runtime_url,
        serve_at_root=True,
    )

    # Health check — matches AgentCore A2A protocol contract
    async def ping(request):
        return JSONResponse({"status": "Healthy", "time_of_last_update": int(time.time())})

    a2a_app = a2a_server.to_fastapi_app()
    a2a_app.add_middleware(IdentityMiddleware)

    app = FastAPI()
    app.add_api_route("/ping", ping, methods=["GET"])
    app.mount("/", a2a_app)

    return app
