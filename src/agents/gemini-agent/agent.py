"""Gemini agent — thin wrapper around shared agent code."""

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
    os.environ["GOOGLE_API_KEY"] = _resp["SecretString"]

from shared.agent_core import create_agent, create_app

MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
NAME = "gemini_demo_agent"
DESCRIPTION = "Demo agent using Google Gemini, with weather and calculator tools."
AGENT_CARD = os.path.join(os.path.dirname(__file__), "agent_card.json")
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "9000"))

root_agent = create_agent(MODEL, NAME, DESCRIPTION)
app = create_app(root_agent, AGENT_CARD, HOST, PORT)

if __name__ == "__main__":
    print(f"Starting {NAME} (A2A) on {HOST}:{PORT} — Model: {MODEL}")
    uvicorn.run(app, host=HOST, port=PORT)
