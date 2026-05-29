"""Strands Bedrock agent — native BedrockModel, Gateway MCP tools."""

import os
import sys
import uvicorn

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))

from strands import Agent
from strands.models.bedrock import BedrockModel
from shared.strands_agent_core import (
    create_gateway_mcp_client,
    create_direct_mcp_client,
    create_strands_app,
    get_current_user,
    SYSTEM_PROMPT,
)

MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "eu.anthropic.claude-sonnet-4-6")
NAME = "strands_bedrock_agent"
DESCRIPTION = "Strands agent with Bedrock Claude. Weather, calculations, text analysis via Gateway."
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "9000"))
AGENT_CARD = os.path.join(os.path.dirname(__file__), "agent_card.json")

model = BedrockModel(
    model_id=MODEL_ID,
    region_name=os.environ.get("AWS_REGION", "eu-west-1"),
    temperature=0.3,
)

# MCP tools — Strands Agent manages MCPClient lifecycle internally
gateway_client = create_gateway_mcp_client()
direct_client = create_direct_mcp_client()
tools = [get_current_user]
if gateway_client:
    tools.append(gateway_client)
if direct_client:
    tools.append(direct_client)

agent = Agent(
    name=NAME,
    description=DESCRIPTION,
    model=model,
    tools=tools,
    system_prompt=SYSTEM_PROMPT,
)

app = create_strands_app(agent, AGENT_CARD, HOST, PORT)

if __name__ == "__main__":
    print(f"Starting {NAME} (Strands + A2A) on {HOST}:{PORT} — Model: {MODEL_ID}")
    uvicorn.run(app, host=HOST, port=PORT)
