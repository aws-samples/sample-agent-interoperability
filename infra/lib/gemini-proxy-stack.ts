import * as cdk from "aws-cdk-lib";
import * as apigateway from "aws-cdk-lib/aws-apigateway";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as path from "path";
import { Construct } from "constructs";
import { Runtime } from "@aws-cdk/aws-bedrock-agentcore-alpha";

export interface GeminiProxyStackProps extends cdk.StackProps {
  readonly tokenEndpointUrl: string;
  readonly machineClientId: string;
  readonly cognitoM2MSecret: secretsmanager.Secret;
  readonly oauthScopes: string;
  /** Agent runtimes to create routes for. Key = route name, value = Runtime. */
  readonly agentRuntimes: Record<string, Runtime>;
  /** Default agent runtime (for root / route). */
  readonly defaultRuntime: Runtime;
  /** Cognito User Pool ID (for authorizer JWT verification). */
  readonly userPoolId: string;
  /** Allowed Cognito client IDs (for authorizer JWT verification). */
  readonly allowedClientIds: string[];
}

/**
 * Amazon API Gateway + AWS Lambda proxy for Gemini Enterprise → Amazon Bedrock AgentCore A2A.
 * Custom authorizer validates Cognito JWTs (JWKS) and Google OAuth tokens.
 */
export class GeminiProxyStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: GeminiProxyStackProps) {
    super(scope, id, props);

    // Build agent ARN env vars from runtime props
    const agentArnEnvVars: Record<string, string> = {};
    const routeToEnvKey: Record<string, string> = {
      bedrock: "AGENT_ARN_BEDROCK",
      gemini: "AGENT_ARN_GEMINI",
      "strands-bedrock": "AGENT_ARN_STRANDS_BEDROCK",
      "strands-gemini": "AGENT_ARN_STRANDS_GEMINI",
    };
    for (const [route, runtime] of Object.entries(props.agentRuntimes)) {
      const envKey = routeToEnvKey[route] ?? `AGENT_ARN_${route.toUpperCase().replace(/-/g, "_")}`;
      agentArnEnvVars[envKey] = runtime.agentRuntimeArn;
    }

    // Default agent — proxy Lambda builds URL from ARN at runtime
    agentArnEnvVars["AGENTCORE_DEFAULT_ARN"] = props.defaultRuntime.agentRuntimeArn;

    // Shared Lambda code asset with pip deps bundled
    const codeAsset = lambda.Code.fromAsset(
      path.join(__dirname, "../../src/gemini-proxy"),
      {
        bundling: {
          image: lambda.Runtime.PYTHON_3_12.bundlingImage,
          command: [
            "bash", "-c",
            "pip install -r requirements.txt -t /asset-output && cp -a . /asset-output",
          ],
        },
      },
    );

    // Proxy Lambda — routes A2A requests to correct AgentCore agent
    const proxyFn = new lambda.Function(this, "GeminiProxy", {
      functionName: "aws-gcp-agents-gemini-proxy",
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: "handler.handler",
      code: codeAsset,
      timeout: cdk.Duration.seconds(120),
      memorySize: 256,
      environment: {
        ...agentArnEnvVars,
        TOKEN_ENDPOINT: props.tokenEndpointUrl,
        CLIENT_ID: props.machineClientId,
        COGNITO_M2M_SECRET_ARN: props.cognitoM2MSecret.secretArn,
        OAUTH_SCOPES: props.oauthScopes,
      },
    });

    props.cognitoM2MSecret.grantRead(proxyFn);

    // Custom authorizer — validates Cognito JWTs (JWKS) and Google OAuth tokens
    const authorizerFn = new lambda.Function(this, "GoogleAuthorizerFn", {
      functionName: "aws-gcp-agents-google-authorizer",
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: "authorizer.handler",
      code: codeAsset,
      timeout: cdk.Duration.seconds(10),
      memorySize: 128,
      environment: {
        COGNITO_USER_POOL_ID: props.userPoolId,
        COGNITO_REGION: cdk.Stack.of(this).region,
        COGNITO_ALLOWED_CLIENT_IDS: props.allowedClientIds.join(","),
      },
    });

    const authorizer = new apigateway.TokenAuthorizer(
      this,
      "GoogleAuthorizer",
      {
        handler: authorizerFn,
        identitySource: "method.request.header.Authorization",
        resultsCacheTtl: cdk.Duration.seconds(300),
      },
    );

    // API Gateway with custom authorizer
    const api = new apigateway.RestApi(this, "GeminiProxyApi", {
      restApiName: "aws-gcp-agents-gemini-proxy",
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ["*"],
      },
    });

    const proxyIntegration = new apigateway.LambdaIntegration(proxyFn);

    // Root resource with auth (default agent)
    api.root.addMethod("ANY", proxyIntegration, { authorizer });

    // Per-agent routes
    for (const agentRoute of Object.keys(props.agentRuntimes)) {
      const resource = api.root.addResource(agentRoute);
      resource.addMethod("ANY", proxyIntegration, { authorizer });
      resource.addProxy({
        defaultIntegration: proxyIntegration,
        defaultMethodOptions: { authorizer },
        anyMethod: true,
      });
    }

    // Catch-all proxy for sub-paths on root
    api.root.addProxy({
      defaultIntegration: proxyIntegration,
      defaultMethodOptions: { authorizer },
      anyMethod: true,
    });

    new cdk.CfnOutput(this, "ProxyUrl", {
      value: api.url,
      description: "API Gateway URL for Gemini Enterprise agent",
    });
  }
}
