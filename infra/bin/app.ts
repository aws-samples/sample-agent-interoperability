#!/usr/bin/env node
import "source-map-support/register";
import * as cdk from "aws-cdk-lib";
import { GatewayStack } from "../lib/gateway-stack";
import { RuntimeStack } from "../lib/runtime-stack";
import { McpServersStack } from "../lib/mcp-servers-stack";
import { GatewayWiringStack } from "../lib/gateway-wiring-stack";
import { GeminiProxyStack } from "../lib/gemini-proxy-stack";

const app = new cdk.App();

const env = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION ?? "eu-west-1",
};

// Secrets passed as CDK context — routed through Secrets Manager (not stored as env vars)
const clientSecret = app.node.tryGetContext("clientSecret") ?? "";
const googleApiKey = app.node.tryGetContext("googleApiKey") ?? "";

const gatewayStack = new GatewayStack(app, "AwsGcpAgentsGateway", {
  env,
  machineClientSecretValue: clientSecret,
  googleApiKey: googleApiKey || undefined,
});

// Cognito domain derived from pool
const cognitoDomainPrefix = `gcp-agents-demo-${env.account}`;
const tokenEndpointUrl = `https://${cognitoDomainPrefix}.auth.${env.region}.amazoncognito.com/oauth2/token`;
const oauthScopes = "aws-gcp-agents-gateway/read aws-gcp-agents-gateway/write";

const mcpServersStack = new McpServersStack(app, "AwsGcpAgentsMcpServers", {
  env,
  userPool: gatewayStack.userPool,
  machineClient: gatewayStack.machineClient,
});

const runtimeStack = new RuntimeStack(app, "AwsGcpAgentsRuntime", {
  env,
  userPool: gatewayStack.userPool,
  machineClient: gatewayStack.machineClient,
  frontendClientId: gatewayStack.frontendClient.userPoolClientId,
  geminiEnterpriseClientId: gatewayStack.geminiEnterpriseClient.userPoolClientId,
  gatewayUrl: gatewayStack.gateway.gatewayUrl ?? "",
  tokenEndpointUrl,
  machineClientId: gatewayStack.machineClient.userPoolClientId,
  cognitoM2MSecret: gatewayStack.cognitoM2MSecret,
  googleApiKeySecret: gatewayStack.googleApiKeySecret,
  oauthScopes,
  mcpServerBArn: mcpServersStack.serverBRuntime.agentRuntimeArn,
});

// Wire MCP Server A as Gateway target (separate stack, all string props to avoid circular deps)
// Deploy with: -c serverAArn=<arn> -c gatewayId=<id> -c oauth2ProviderArn=<arn>
const serverAArn = app.node.tryGetContext("serverAArn") ?? "";
if (serverAArn) {
  new GatewayWiringStack(app, "AwsGcpAgentsGatewayWiring", {
    env,
    gatewayId: app.node.tryGetContext("gatewayId") ?? "",
    oauth2ProviderArn: app.node.tryGetContext("oauth2ProviderArn") ?? "",
    serverAArn,
  });
}

// Gemini Enterprise proxy — routes to all agent runtimes
// Build agent routes map from available runtimes
const agentRuntimes: Record<string, any> = {};
if (runtimeStack.bedrockRuntime) agentRuntimes["bedrock"] = runtimeStack.bedrockRuntime;
if (runtimeStack.geminiRuntime) agentRuntimes["gemini"] = runtimeStack.geminiRuntime;
if (runtimeStack.strandsBedrockRuntime) agentRuntimes["strands-bedrock"] = runtimeStack.strandsBedrockRuntime;
if (runtimeStack.strandsGeminiRuntime) agentRuntimes["strands-gemini"] = runtimeStack.strandsGeminiRuntime;

new GeminiProxyStack(app, "AwsGcpAgentsGeminiProxy", {
  env,
  tokenEndpointUrl,
  machineClientId: gatewayStack.machineClient.userPoolClientId,
  cognitoM2MSecret: gatewayStack.cognitoM2MSecret,
  oauthScopes,
  agentRuntimes,
  defaultRuntime: runtimeStack.strandsBedrockRuntime ?? runtimeStack.bedrockRuntime,
  userPoolId: gatewayStack.userPool.userPoolId,
  allowedClientIds: [
    gatewayStack.machineClient.userPoolClientId,
    gatewayStack.frontendClient.userPoolClientId,
    gatewayStack.geminiEnterpriseClient.userPoolClientId,
  ],
});

app.synth();
