import * as cdk from "aws-cdk-lib";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as ecr_assets from "aws-cdk-lib/aws-ecr-assets";
import * as path from "path";
import { Construct } from "constructs";
import {
  Runtime,
  AgentRuntimeArtifact,
  ProtocolType,
  RuntimeAuthorizerConfiguration,
} from "@aws-cdk/aws-bedrock-agentcore-alpha";

export interface McpServersStackProps extends cdk.StackProps {
  readonly userPool: cognito.IUserPool;
  readonly machineClient: cognito.IUserPoolClient;
}

export class McpServersStack extends cdk.Stack {
  public readonly serverARuntime: Runtime;
  public readonly serverBRuntime: Runtime;

  constructor(scope: Construct, id: string, props: McpServersStackProps) {
    super(scope, id, props);

    const cognitoAuth = RuntimeAuthorizerConfiguration.usingCognito(
      props.userPool,
      [props.machineClient],
    );

    // MCP Server A: text-analysis (Gateway target)
    // Allows both M2M client (direct access) and auth-code client (Gateway OAuth2 provider)
    const discoveryUrl = `https://cognito-idp.${this.region}.amazonaws.com/${props.userPool.userPoolId}/.well-known/openid-configuration`;
    this.serverARuntime = new Runtime(this, "McpServerA", {
      runtimeName: "mcp_text_analysis",
      description: "MCP Server A: Text analysis tools. Registered as Gateway target.",
      agentRuntimeArtifact: AgentRuntimeArtifact.fromAsset(
        path.join(__dirname, "../../src/mcp-server-gateway"),
        { platform: ecr_assets.Platform.LINUX_ARM64 },
      ),
      protocolConfiguration: ProtocolType.MCP,
      authorizerConfiguration: RuntimeAuthorizerConfiguration.usingJWT(
        discoveryUrl,
        [
          props.machineClient.userPoolClientId, // M2M client (direct access)
          "5q6lvfjshcjr0bpi33cm75tc0b",         // Auth-code client (Gateway OAuth2)
        ],
      ),
    });
    this.serverARuntime.addEndpoint("default");

    // MCP Server B: unit-conversion (consumed directly, no Gateway)
    this.serverBRuntime = new Runtime(this, "McpServerB", {
      runtimeName: "mcp_unit_conversion",
      description: "MCP Server B: Unit conversion tools. Consumed directly by agents.",
      agentRuntimeArtifact: AgentRuntimeArtifact.fromAsset(
        path.join(__dirname, "../../src/mcp-server-direct"),
        { platform: ecr_assets.Platform.LINUX_ARM64 },
      ),
      protocolConfiguration: ProtocolType.MCP,
      authorizerConfiguration: cognitoAuth,
    });
    this.serverBRuntime.addEndpoint("default");

    // Outputs
    new cdk.CfnOutput(this, "ServerAArn", {
      value: this.serverARuntime.agentRuntimeArn,
    });
    new cdk.CfnOutput(this, "ServerBArn", {
      value: this.serverBRuntime.agentRuntimeArn,
    });
  }
}
