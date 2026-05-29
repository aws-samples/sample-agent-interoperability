"""Direct MCP tool wiring for MCP Server B (unit conversion).

Connects directly to MCP Server B on Amazon Bedrock AgentCore Runtime,
bypassing the Gateway. Reuses the same Cognito M2M auth.
"""

import logging
import os

from google.adk.tools.mcp_tool.mcp_toolset import McpToolset
from google.adk.tools.mcp_tool.mcp_session_manager import StreamableHTTPConnectionParams
from shared.gateway_tools import CognitoTokenManager, TOKEN_ENDPOINT, CLIENT_ID, CLIENT_SECRET, OAUTH_SCOPES

logger = logging.getLogger(__name__)

DIRECT_MCP_ARN = os.environ.get("DIRECT_MCP_ARN", "")


def _arn_to_mcp_url(arn: str) -> str:
    """Build MCP invocations URL from an AgentCore runtime ARN."""
    from urllib.parse import quote
    region = arn.split(":")[3]
    return f"https://bedrock-agentcore.{region}.amazonaws.com/runtimes/{quote(arn, safe='')}/invocations?qualifier=DEFAULT"


def create_direct_mcp_toolset() -> McpToolset:
    """Create an McpToolset connected directly to MCP Server B."""
    if not DIRECT_MCP_ARN:
        raise ValueError("DIRECT_MCP_ARN env var not set")

    token_manager = CognitoTokenManager(
        token_endpoint=TOKEN_ENDPOINT,
        client_id=CLIENT_ID,
        client_secret=CLIENT_SECRET,
        scopes=OAUTH_SCOPES,
    )

    token = token_manager.get_token()

    url = _arn_to_mcp_url(DIRECT_MCP_ARN)
    logger.info(f"Direct MCP URL: {url[:80]}...")

    return McpToolset(
        connection_params=StreamableHTTPConnectionParams(
            url=url,
            headers={"Authorization": f"Bearer {token}"},
            timeout=120,
            terminate_on_close=False,
        ),
    )
