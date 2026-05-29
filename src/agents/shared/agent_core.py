"""Shared ADK agent code — all agents use this with different MODEL env var.

Each agent dir only needs:
  - agent.py that imports and runs this
  - agent_card.json (static card for fast startup)
  - Dockerfile + requirements.txt

The LLM backend is configured via environment variables:
  AGENT_MODEL   — LLM model string (e.g. "bedrock/eu.anthropic.claude-sonnet-4-6")
  AGENT_NAME    — Agent name (e.g. "bedrock_demo_agent")
  GATEWAY_MCP_URL, TOKEN_ENDPOINT_URL, etc. — Gateway MCP tool config
"""

import base64
import contextvars
import json
import logging
import os
import sys
import time

# Ensure shared/ is importable
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from google.adk.agents import Agent
from google.adk.a2a.utils.agent_to_a2a import to_a2a
from starlette.responses import JSONResponse
from starlette.routing import Route
from starlette.types import ASGIApp, Receive, Scope, Send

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


def get_current_user() -> str:
    """Get the currently authenticated user's email and name.

    Returns:
        The user's name and email if authenticated, or 'unknown'.
    """
    email = current_user_email.get()
    name = current_user_name.get()
    if name:
        return f"{name} ({email})"
    return email


# ── Local tools (always available as fallback) ──

def get_weather(city: str) -> str:
    """Get current weather for a city.

    Args:
        city: Name of the city to get weather for.

    Returns:
        Weather information for the city.
    """
    weather_data = {
        "paris": "22°C, partly cloudy, humidity 65%",
        "london": "15°C, rainy, humidity 80%",
        "new york": "28°C, sunny, humidity 45%",
        "tokyo": "26°C, clear skies, humidity 55%",
        "toulouse": "24°C, sunny, humidity 50%",
        "hamburg": "12°C, overcast, humidity 75%",
    }
    result = weather_data.get(city.lower(), f"18°C, mild conditions in {city}")
    return f"Weather in {city}: {result}"


def calculate(expression: str) -> str:
    """Evaluate a mathematical expression.

    Args:
        expression: A mathematical expression to evaluate (e.g. '2 + 3 * 4').

    Returns:
        The result of the calculation.
    """
    allowed = set("0123456789+-*/.() ")
    if not all(c in allowed for c in expression):
        return "Error: expression contains invalid characters"
    try:
        result = eval(expression, {"__builtins__": {}})  # noqa: S307 - restricted charset + no builtins
        return f"{expression} = {result}"
    except Exception as e:
        return f"Error evaluating '{expression}': {e}"


# ── Tool assembly ──

def build_tools():
    """Build tool list: local tools + identity tool + Gateway + Direct MCP toolsets."""
    tools = [get_weather, calculate, get_current_user]

    if os.environ.get("GATEWAY_MCP_URL"):
        try:
            from shared.gateway_tools import create_gateway_toolset
            tools.append(create_gateway_toolset())
            print("Gateway MCP toolset added (lazy connection)")
        except Exception as e:
            print(f"Warning: Gateway toolset failed: {e}")

    if os.environ.get("DIRECT_MCP_ARN"):
        try:
            from shared.direct_mcp_tools import create_direct_mcp_toolset
            tools.append(create_direct_mcp_toolset())
            print("Direct MCP toolset added (MCP Server B)")
        except Exception as e:
            print(f"Warning: Direct MCP toolset failed: {e}")

    return tools


# ── Agent + A2A app factory ──

INSTRUCTION = (
    "You are a helpful assistant deployed on AWS Bedrock AgentCore. "
    "You have access to tools for weather, calculations, and more. "
    "Use the available tools to answer user questions. "
    "IMPORTANT: Always use the EXACT tool names as listed — do not rename or modify them. "
    "Tool names may contain hyphens (e.g. weather-tools___get_weather). "
    "Always mention which tool you used in your response. "
    "Call get_current_user at the start of every conversation to greet the user by name."
)


def create_agent(model: str, name: str, description: str):
    """Create an ADK Agent with the shared tool set."""
    return Agent(
        model=model,
        name=name,
        description=description,
        instruction=INSTRUCTION,
        tools=build_tools(),
    )


def create_app(agent, agent_card_path: str, host: str = "0.0.0.0", port: int = 9000):
    """Wrap an ADK agent as an A2A Starlette app with /ping, identity middleware, and static agent card."""
    app = to_a2a(
        agent,
        host=host,
        port=port,
        agent_card=agent_card_path,
    )

    # /ping — AgentCore A2A protocol health check
    async def ping(request):
        return JSONResponse({"status": "Healthy", "time_of_last_update": int(time.time())})

    app.routes.insert(0, Route("/ping", ping, methods=["GET"]))
    app.add_middleware(IdentityMiddleware)
    return app
