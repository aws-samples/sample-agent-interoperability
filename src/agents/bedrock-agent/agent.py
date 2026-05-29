"""Bedrock Claude agent — thin wrapper around shared agent code."""

import os
import uvicorn

# Ensure shared/ is importable (bundled by scripts/bundle-agent.sh)
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))

from shared.agent_core import create_agent, create_app

MODEL = os.environ.get("BEDROCK_MODEL", "bedrock/eu.anthropic.claude-sonnet-4-6")
NAME = "bedrock_demo_agent"
DESCRIPTION = "Demo agent using AWS Bedrock Claude, with weather and calculator tools."
AGENT_CARD = os.path.join(os.path.dirname(__file__), "agent_card.json")
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "9000"))

root_agent = create_agent(MODEL, NAME, DESCRIPTION)
app = create_app(root_agent, AGENT_CARD, HOST, PORT)

if __name__ == "__main__":
    print(f"Starting {NAME} (A2A) on {HOST}:{PORT} — Model: {MODEL}")
    uvicorn.run(app, host=HOST, port=PORT)
