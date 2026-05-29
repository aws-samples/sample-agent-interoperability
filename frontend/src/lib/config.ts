/** Agent configuration for the demo.
 *
 * Values are read from Vite environment variables (set by scripts/setup-frontend.sh).
 * Run `bash scripts/setup-frontend.sh` after CDK deploy to generate frontend/.env.
 */

const REGION = import.meta.env.VITE_REGION ?? "eu-west-1";
const ACCOUNT_ARN_PREFIX = `arn:aws:bedrock-agentcore:${REGION}`;

export interface AgentConfig {
  id: string;
  name: string;
  framework: string;
  llmBackend: string;
  color: string;
  runtimeArn: string;
  description: string;
}

export const AGENTS: AgentConfig[] = [
  {
    id: "adk-bedrock",
    name: "ADK Bedrock",
    framework: "ADK",
    llmBackend: "Claude Sonnet 4.6",
    color: "#0891b2",
    runtimeArn: import.meta.env.VITE_BEDROCK_ARN ?? "",
    description: "ADK agent using Anthropic Claude via Amazon Bedrock",
  },
  {
    id: "adk-gemini",
    name: "ADK Gemini",
    framework: "ADK",
    llmBackend: "Gemini 2.5 Flash",
    color: "#ca8a04",
    runtimeArn: import.meta.env.VITE_GEMINI_ARN ?? "",
    description: "ADK agent using Google Gemini natively",
  },
  {
    id: "strands-bedrock",
    name: "Strands Bedrock",
    framework: "Strands",
    llmBackend: "Claude Sonnet 4.6",
    color: "#059669",
    runtimeArn: import.meta.env.VITE_STRANDS_BEDROCK_ARN ?? "",
    description: "Strands agent with native BedrockModel, Gateway + Direct MCP tools",
  },
  {
    id: "strands-gemini",
    name: "Strands Gemini",
    framework: "Strands",
    llmBackend: "Gemini 2.5 Flash",
    color: "#7c3aed",
    runtimeArn: import.meta.env.VITE_STRANDS_GEMINI_ARN ?? "",
    description: "Strands agent with native GeminiModel, Gateway + Direct MCP tools",
  },
].filter((a) => a.runtimeArn); // Only show agents with configured ARNs

export const COGNITO_DOMAIN = import.meta.env.VITE_COGNITO_DOMAIN ?? "";
export const FRONTEND_CLIENT_ID = import.meta.env.VITE_FRONTEND_CLIENT_ID ?? "";
export { REGION };
