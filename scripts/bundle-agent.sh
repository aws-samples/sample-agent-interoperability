#!/bin/bash
# Bundle shared modules into each agent directory for AgentCore deployment.
# CDK fromCodeAsset uploads a single directory — shared/ must be inside it.

set -euo pipefail

AGENTS_DIR="$(cd "$(dirname "$0")/../src/agents" && pwd)"
SHARED_DIR="$AGENTS_DIR/shared"

for agent_dir in "$AGENTS_DIR"/bedrock-agent "$AGENTS_DIR"/gemini-agent "$AGENTS_DIR"/strands-bedrock-agent "$AGENTS_DIR"/strands-gemini-agent; do
  if [ -d "$agent_dir" ]; then
    echo "Bundling shared/ into $(basename "$agent_dir")"
    rm -rf "$agent_dir/shared"
    cp -r "$SHARED_DIR" "$agent_dir/shared"
  fi
done

echo "Done. Now run: cd infra && npx cdk deploy AwsGcpAgentsRuntime"
