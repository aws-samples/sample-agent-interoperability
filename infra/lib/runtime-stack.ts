import * as cdk from "aws-cdk-lib";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as ecr_assets from "aws-cdk-lib/aws-ecr-assets";
import * as iam from "aws-cdk-lib/aws-iam";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as path from "path";
import { Construct } from "constructs";
import {
  Runtime,
  AgentRuntimeArtifact,
  ProtocolType,
  RuntimeAuthorizerConfiguration,
} from "@aws-cdk/aws-bedrock-agentcore-alpha";

export interface RuntimeStackProps extends cdk.StackProps {
  readonly userPool: cognito.IUserPool;
  readonly machineClient: cognito.IUserPoolClient;
  readonly frontendClientId?: string;
  readonly geminiEnterpriseClientId?: string;
  readonly gatewayUrl: string;
  readonly tokenEndpointUrl: string;
  readonly machineClientId: string;
  readonly cognitoM2MSecret: secretsmanager.Secret;
  readonly googleApiKeySecret?: secretsmanager.Secret;
  readonly oauthScopes: string;
  readonly mcpServerBArn?: string;
}

/** Shared helper to create an agent runtime with common config. */
function createAgentRuntime(
  scope: Construct,
  id: string,
  props: {
    runtimeName: string;
    description: string;
    agentDir: string;
    envVars: Record<string, string>;
    userPool: cognito.IUserPool;
    machineClient: cognito.IUserPoolClient;
    extraClientIds?: string[];
  },
): Runtime {
  const runtime = new Runtime(scope, id, {
    runtimeName: props.runtimeName,
    description: props.description,
    agentRuntimeArtifact: AgentRuntimeArtifact.fromAsset(
      props.agentDir,
      {
        platform: ecr_assets.Platform.LINUX_ARM64,
        exclude: [".venv", "__pycache__", "*.pyc", ".agentcore"],
      },
    ),
    protocolConfiguration: ProtocolType.A2A,
    // Accept M2M, frontend, and Gemini Enterprise clients
    authorizerConfiguration: RuntimeAuthorizerConfiguration.usingJWT(
      `https://cognito-idp.${cdk.Stack.of(scope).region}.amazonaws.com/${props.userPool.userPoolId}/.well-known/openid-configuration`,
      [
        props.machineClient.userPoolClientId,
        ...(props.extraClientIds ?? []),
      ],
    ),
    // Pass Authorization header through to agent container (for identity extraction)
    requestHeaderConfiguration: {
      allowlistedHeaders: ["Authorization"],
    },
    environmentVariables: props.envVars,
  });

  // Grant Bedrock model + AgentCore access (scoped to account/region)
  const region = cdk.Stack.of(scope).region;
  const account = cdk.Stack.of(scope).account;
  runtime.role.addToPrincipalPolicy(
    new iam.PolicyStatement({
      actions: [
        "bedrock:InvokeModel",
        "bedrock:InvokeModelWithResponseStream",
      ],
      resources: [
        `arn:aws:bedrock:*::foundation-model/*`,
        `arn:aws:bedrock:*:${account}:inference-profile/*`,
      ],
    }),
  );
  runtime.role.addToPrincipalPolicy(
    new iam.PolicyStatement({
      actions: [
        "bedrock-agentcore:GetWorkloadAccessToken",
        "bedrock-agentcore:InvokeAgentRuntime",
      ],
      resources: [`arn:aws:bedrock-agentcore:${region}:${account}:runtime/*`],
    }),
  );

  runtime.addEndpoint("default");
  return runtime;
}

export class RuntimeStack extends cdk.Stack {
  public readonly bedrockRuntime: Runtime;
  public readonly geminiRuntime?: Runtime;
  public readonly strandsBedrockRuntime?: Runtime;
  public readonly strandsGeminiRuntime?: Runtime;

  constructor(scope: Construct, id: string, props: RuntimeStackProps) {
    super(scope, id, props);

    // MCP Server B (unit conversion) — direct connection, bypassing Gateway
    // Pass raw ARN — agent code builds the URL at runtime (CDK tokens can't be URL-encoded at synth time)
    const mcpServerBArn = props.mcpServerBArn ?? "";

    const gatewayEnvVars = {
      GATEWAY_MCP_URL: props.gatewayUrl,
      DIRECT_MCP_ARN: mcpServerBArn,
      TOKEN_ENDPOINT_URL: props.tokenEndpointUrl,
      COGNITO_CLIENT_ID: props.machineClientId,
      COGNITO_M2M_SECRET_ARN: props.cognitoM2MSecret.secretArn,
      OAUTH_SCOPES: props.oauthScopes,
    };

    const extraClientIds = [
      ...(props.frontendClientId ? [props.frontendClientId] : []),
      ...(props.geminiEnterpriseClientId ? [props.geminiEnterpriseClientId] : []),
    ];

    // Bedrock Agent (always deployed)
    this.bedrockRuntime = createAgentRuntime(this, "BedrockAgentRuntime", {
      runtimeName: "bedrock_demo_agent",
      description: "ADK agent with Bedrock Claude Sonnet 4.6, exposed via A2A",
      agentDir: path.join(__dirname, "../../src/agents/bedrock-agent"),
      envVars: {
        BEDROCK_MODEL: "bedrock/eu.anthropic.claude-sonnet-4-6",
        ...gatewayEnvVars,
      },
      userPool: props.userPool,
      machineClient: props.machineClient,
      extraClientIds,
    });

    new cdk.CfnOutput(this, "BedrockAgentArn", {
      value: this.bedrockRuntime.agentRuntimeArn,
    });

    // Gemini Agent (deploy when Google API key secret exists)
    if (props.googleApiKeySecret) {
      this.geminiRuntime = createAgentRuntime(this, "GeminiAgentRuntime", {
        runtimeName: "gemini_demo_agent",
        description: "ADK agent with Google Gemini 2.0 Flash, exposed via A2A",
        agentDir: path.join(__dirname, "../../src/agents/gemini-agent"),
        envVars: {
          GEMINI_MODEL: "gemini-2.5-flash",
          GOOGLE_API_KEY_SECRET_ARN: props.googleApiKeySecret.secretArn,
          ...gatewayEnvVars,
        },
        userPool: props.userPool,
        machineClient: props.machineClient,
        extraClientIds,
      });

      new cdk.CfnOutput(this, "GeminiAgentArn", {
        value: this.geminiRuntime.agentRuntimeArn,
      });
    }



    // ── Strands Agents (deploy with -c deployStrands=true) ──
    const deployStrands = this.node.tryGetContext("deployStrands") === "true";
    if (deployStrands) {
      // Strands Bedrock Agent — native BedrockModel, no LiteLLM
      this.strandsBedrockRuntime = createAgentRuntime(this, "StrandsBedrockRuntime", {
        runtimeName: "strands_bedrock_agent",
        description: "Strands agent with native Bedrock Claude, A2A + Gateway MCP",
        agentDir: path.join(__dirname, "../../src/agents/strands-bedrock-agent"),
        envVars: {
          BEDROCK_MODEL_ID: "eu.anthropic.claude-sonnet-4-6",
          AWS_REGION: "eu-west-1",
          ...gatewayEnvVars,
        },
        userPool: props.userPool,
        machineClient: props.machineClient,
        extraClientIds,
      });

      new cdk.CfnOutput(this, "StrandsBedrockArn", {
        value: this.strandsBedrockRuntime.agentRuntimeArn,
      });

      // Strands Gemini Agent — native GeminiModel via Strands
      if (props.googleApiKeySecret) {
        this.strandsGeminiRuntime = createAgentRuntime(this, "StrandsGeminiRuntime", {
          runtimeName: "strands_gemini_agent",
          description: "Strands agent with native Gemini 2.5 Flash, A2A + Gateway MCP",
          agentDir: path.join(__dirname, "../../src/agents/strands-gemini-agent"),
          envVars: {
            GEMINI_MODEL: "gemini-2.5-flash",
            GOOGLE_API_KEY_SECRET_ARN: props.googleApiKeySecret.secretArn,
            ...gatewayEnvVars,
          },
          userPool: props.userPool,
          machineClient: props.machineClient,
          extraClientIds,
        });

        new cdk.CfnOutput(this, "StrandsGeminiArn", {
          value: this.strandsGeminiRuntime.agentRuntimeArn,
        });
      }
    }

    // Grant Secrets Manager read to all runtimes
    const allRuntimes = [
      this.bedrockRuntime,
      this.geminiRuntime,
      this.strandsBedrockRuntime,
      this.strandsGeminiRuntime,
    ].filter((r): r is Runtime => r !== undefined);
    for (const runtime of allRuntimes) {
      props.cognitoM2MSecret.grantRead(runtime.role);
      if (props.googleApiKeySecret) {
        props.googleApiKeySecret.grantRead(runtime.role);
      }
    }

    // ── Google OIDC Runtime (for Gemini Enterprise integration) ──
    // Separate runtime accepting Google OAuth tokens instead of Cognito
    // Deploy with: -c googleClientId=<gcp-oauth-client-id>
    const googleClientId = this.node.tryGetContext("googleClientId");
    if (googleClientId) {
      const googleOidcRuntime = new Runtime(this, "GoogleOidcBedrockRuntime", {
        runtimeName: "bedrock_google_oidc",
        description: "Bedrock agent accepting Google OIDC tokens (for Gemini Enterprise)",
        agentRuntimeArtifact: AgentRuntimeArtifact.fromAsset(
          path.join(__dirname, "../../src/agents/bedrock-agent"),
          {
            platform: ecr_assets.Platform.LINUX_ARM64,
            exclude: [".venv", "__pycache__", "*.pyc", ".agentcore"],
          },
        ),
        protocolConfiguration: ProtocolType.A2A,
        // Accept Google-issued JWTs from Gemini Enterprise
        // Allow both the user's OAuth client and the GCP project number as audience
        authorizerConfiguration: RuntimeAuthorizerConfiguration.usingJWT(
          "https://accounts.google.com/.well-known/openid-configuration",
          [googleClientId], // allowedClients
          [googleClientId, "291284711622"], // allowedAudience (project number)
        ),
        environmentVariables: {
          BEDROCK_MODEL: "bedrock/eu.anthropic.claude-sonnet-4-6",
          ...gatewayEnvVars,
        },
      });

      googleOidcRuntime.role.addToPrincipalPolicy(
        new iam.PolicyStatement({
          actions: [
            "bedrock:InvokeModel",
            "bedrock:InvokeModelWithResponseStream",
          ],
          resources: [`arn:aws:bedrock:${this.region}::foundation-model/*`],
        }),
      );
      googleOidcRuntime.role.addToPrincipalPolicy(
        new iam.PolicyStatement({
          actions: [
            "bedrock-agentcore:GetWorkloadAccessToken",
            "bedrock-agentcore:InvokeAgentRuntime",
          ],
          resources: [`arn:aws:bedrock-agentcore:${this.region}:${this.account}:runtime/*`],
        }),
      );

      googleOidcRuntime.addEndpoint("default");

      new cdk.CfnOutput(this, "GoogleOidcBedrockArn", {
        value: googleOidcRuntime.agentRuntimeArn,
      });
    }
  }
}
