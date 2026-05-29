"""Shared Gateway MCP tool wiring with Cognito OAuth2 auth."""

import base64
import logging
import os
import time
from typing import Optional

import httpx
from google.adk.tools.mcp_tool.mcp_toolset import McpToolset
from google.adk.tools.mcp_tool.mcp_session_manager import StreamableHTTPConnectionParams

logger = logging.getLogger(__name__)

# Gateway configuration from environment
GATEWAY_URL = os.environ.get("GATEWAY_MCP_URL", "")
TOKEN_ENDPOINT = os.environ.get("TOKEN_ENDPOINT_URL", "")
CLIENT_ID = os.environ.get("COGNITO_CLIENT_ID", "")
CLIENT_SECRET = os.environ.get("COGNITO_CLIENT_SECRET", "")
OAUTH_SCOPES = os.environ.get("OAUTH_SCOPES", "")


class CognitoTokenManager:
    """Manages OAuth2 tokens from Cognito using client credentials flow."""

    def __init__(
        self,
        token_endpoint: str,
        client_id: str,
        client_secret: str,
        scopes: str,
    ):
        self.token_endpoint = token_endpoint
        self.client_id = client_id
        self.client_secret = client_secret
        self.scopes = scopes
        self._token: Optional[str] = None
        self._expires_at: float = 0

    def get_token(self) -> str:
        """Get a valid OAuth2 token, refreshing if needed."""
        if self._token and time.time() < self._expires_at - 60:
            return self._token

        auth = base64.b64encode(
            f"{self.client_id}:{self.client_secret}".encode()
        ).decode()

        response = httpx.post(
            self.token_endpoint,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "Authorization": f"Basic {auth}",
            },
            data={
                "grant_type": "client_credentials",
                "scope": self.scopes,
            },
        )
        response.raise_for_status()
        data = response.json()

        self._token = data["access_token"]
        self._expires_at = time.time() + data.get("expires_in", 3600)
        logger.info("Obtained new Cognito OAuth2 token")
        return self._token


def create_gateway_toolset() -> McpToolset:
    """Create an McpToolset connected to the AgentCore Gateway MCP endpoint.

    Required environment variables:
        GATEWAY_MCP_URL: The Gateway MCP endpoint URL
        TOKEN_ENDPOINT_URL: Cognito OAuth2 token endpoint
        COGNITO_CLIENT_ID: M2M client ID
        COGNITO_CLIENT_SECRET: M2M client secret
        OAUTH_SCOPES: Space-separated scopes
    """
    if not all([GATEWAY_URL, TOKEN_ENDPOINT, CLIENT_ID, CLIENT_SECRET]):
        raise ValueError(
            "Missing required env vars: GATEWAY_MCP_URL, TOKEN_ENDPOINT_URL, "
            "COGNITO_CLIENT_ID, COGNITO_CLIENT_SECRET"
        )

    token_manager = CognitoTokenManager(
        token_endpoint=TOKEN_ENDPOINT,
        client_id=CLIENT_ID,
        client_secret=CLIENT_SECRET,
        scopes=OAUTH_SCOPES,
    )

    # Auth headers must be in StreamableHTTPConnectionParams.headers (not header_provider)
    # because header_provider is not called during MCP session creation/handshake.
    token = token_manager.get_token()

    return McpToolset(
        connection_params=StreamableHTTPConnectionParams(
            url=GATEWAY_URL,
            headers={"Authorization": f"Bearer {token}"},
            timeout=120,
            terminate_on_close=False,  # Required for AgentCore Runtime MCP proxy
        ),
    )
