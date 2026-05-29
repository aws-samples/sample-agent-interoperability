"""Strands Gemini agent — native GeminiModel, Gateway MCP tools."""

import os
import sys
import uvicorn

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))

# Fetch Google API key from Secrets Manager before SDK import
_api_key_arn = os.environ.get("GOOGLE_API_KEY_SECRET_ARN", "")
if _api_key_arn:
    import boto3
    _resp = boto3.client("secretsmanager").get_secret_value(SecretId=_api_key_arn)
    os.environ["GEMINI_API_KEY"] = _resp["SecretString"]

from strands import Agent
from strands.models.gemini import GeminiModel
from shared.strands_agent_core import (
    create_gateway_mcp_client,
    create_direct_mcp_client,
    create_strands_app,
    get_current_user,
    SYSTEM_PROMPT,
)

MODEL_ID = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
NAME = "strands_gemini_agent"
DESCRIPTION = "Strands agent with Gemini 2.5 Flash. Weather, calculations, text analysis via Gateway."
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "9000"))
AGENT_CARD = os.path.join(os.path.dirname(__file__), "agent_card.json")

model = GeminiModel(
    client_args={"api_key": os.environ.get("GEMINI_API_KEY", "")},
    model_id=MODEL_ID,
    params={"temperature": 0.7},
)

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
