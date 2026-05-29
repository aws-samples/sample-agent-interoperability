import * as cdk from "aws-cdk-lib";
import * as bedrockagentcore from "aws-cdk-lib/aws-bedrockagentcore";
import { Construct } from "constructs";

/**
 * Wires MCP Server A as a Gateway MCP server target with OAuth2 auth.
 *
 * Required context:
 *   -c serverAArn=<mcp-server-a-runtime-arn>
 */
export interface GatewayWiringStackProps extends cdk.StackProps {
  readonly gatewayId: string;
  readonly oauth2ProviderArn: string;
  readonly serverAArn: string;
}

export class GatewayWiringStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: GatewayWiringStackProps) {
    super(scope, id, props);

    if (!props.serverAArn) {
      console.log("Skipping GatewayWiring: no serverAArn provided");
      return;
    }

    new bedrockagentcore.CfnGatewayTarget(this, "TextAnalysisTarget", {
      gatewayIdentifier: props.gatewayId,
      name: "text-analysis-mcp",
      description:
        "Text analysis MCP server (word count, summarize, keywords)",
      targetConfiguration: {
        mcp: {
          mcpServer: {
            endpoint: `https://bedrock-agentcore.${this.region}.amazonaws.com/runtimes/${encodeURIComponent(props.serverAArn)}/invocations?qualifier=DEFAULT`,
          },
        },
      },
      credentialProviderConfigurations: [
        {
          credentialProviderType: "OAUTH",
          credentialProvider: {
            oauthCredentialProvider: {
              providerArn: props.oauth2ProviderArn,
              scopes: [
                "aws-gcp-agents-gateway/read",
                "aws-gcp-agents-gateway/write",
              ],
            },
          },
        },
      ],
    });
  }
}
