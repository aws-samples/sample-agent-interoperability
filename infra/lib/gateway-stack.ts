import * as cdk from "aws-cdk-lib";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as path from "path";
import { Construct } from "constructs";
import {
  Gateway,
  GatewayAuthorizer,
  ToolSchema,
} from "@aws-cdk/aws-bedrock-agentcore-alpha";

export interface GatewayStackProps extends cdk.StackProps {
  readonly machineClientSecretValue: string;
  readonly googleApiKey?: string;
}

export class GatewayStack extends cdk.Stack {
  public readonly gateway: Gateway;
  public readonly userPool: cognito.UserPool;
  public readonly machineClient: cognito.UserPoolClient;
  public readonly frontendClient: cognito.UserPoolClient;
  public readonly geminiEnterpriseClient: cognito.UserPoolClient;
  public readonly cognitoM2MSecret: secretsmanager.Secret;
  public readonly googleApiKeySecret?: secretsmanager.Secret;

  constructor(scope: Construct, id: string, props: GatewayStackProps) {
    super(scope, id, props);

    // Cognito User Pool
    this.userPool = new cognito.UserPool(this, "UserPool", {
      userPoolName: "aws-gcp-agents-pool",
      selfSignUpEnabled: false,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // Cognito Domain (prefix cannot contain "aws")
    const domainPrefix = `gcp-agents-demo-${this.account}`;
    const domain = this.userPool.addDomain("Domain", {
      cognitoDomain: { domainPrefix },
    });

    // Resource Server with gateway scopes
    const resourceServer = this.userPool.addResourceServer("ResourceServer", {
      identifier: "aws-gcp-agents-gateway",
      userPoolResourceServerName: "aws-gcp-agents-gateway",
      scopes: [
        new cognito.ResourceServerScope({
          scopeName: "read",
          scopeDescription: "Read access to gateway tools",
        }),
        new cognito.ResourceServerScope({
          scopeName: "write",
          scopeDescription: "Write access to gateway tools",
        }),
      ],
    });

    // M2M Client for OAuth2 Client Credentials flow (agent-to-gateway auth)
    this.machineClient = this.userPool.addClient("MachineClient", {
      userPoolClientName: "aws-gcp-agents-m2m",
      generateSecret: true,
      oAuth: {
        flows: { clientCredentials: true },
        scopes: [
          cognito.OAuthScope.resourceServer(resourceServer, {
            scopeName: "read",
            scopeDescription: "Read access",
          }),
          cognito.OAuthScope.resourceServer(resourceServer, {
            scopeName: "write",
            scopeDescription: "Write access",
          }),
        ],
      },
    });

    // Frontend client — public (no secret), PKCE auth code flow with Google federation
    this.frontendClient = this.userPool.addClient("FrontendClient", {
      userPoolClientName: "react-frontend-google",
      generateSecret: false,
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [
          cognito.OAuthScope.OPENID,
          cognito.OAuthScope.EMAIL,
          cognito.OAuthScope.PROFILE,
          cognito.OAuthScope.resourceServer(resourceServer, {
            scopeName: "read",
            scopeDescription: "Read access",
          }),
          cognito.OAuthScope.resourceServer(resourceServer, {
            scopeName: "write",
            scopeDescription: "Write access",
          }),
        ],
        callbackUrls: [
          "http://localhost:3000/callback",
          "http://localhost:5173/callback",
        ],
        logoutUrls: [
          "http://localhost:3000",
          "http://localhost:5173",
        ],
      },
      supportedIdentityProviders: [
        cognito.UserPoolClientIdentityProvider.custom("Google"),
      ],
    });

    // Gemini Enterprise client — confidential (with secret), auth code flow with Google federation
    // Used by Gemini Enterprise's server-side OAuth to obtain Cognito tokens
    this.geminiEnterpriseClient = this.userPool.addClient("GeminiEnterpriseClient", {
      userPoolClientName: "gemini-enterprise-authcode",
      generateSecret: true,
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [
          cognito.OAuthScope.OPENID,
          cognito.OAuthScope.EMAIL,
          cognito.OAuthScope.PROFILE,
          cognito.OAuthScope.resourceServer(resourceServer, {
            scopeName: "read",
            scopeDescription: "Read access",
          }),
          cognito.OAuthScope.resourceServer(resourceServer, {
            scopeName: "write",
            scopeDescription: "Write access",
          }),
        ],
        callbackUrls: [
          "https://vertexaisearch.cloud.google.com/oauth-redirect",
          "https://vertexaisearch.cloud.google.com/static/oauth/oauth.html",
        ],
      },
      supportedIdentityProviders: [
        cognito.UserPoolClientIdentityProvider.custom("Google"),
      ],
    });

    // Secrets Manager — store M2M client secret
    this.cognitoM2MSecret = new secretsmanager.Secret(this, "CognitoM2MSecret", {
      secretName: "aws-gcp-agents/cognito-m2m",
      secretStringValue: cdk.SecretValue.unsafePlainText(props.machineClientSecretValue),
      description: "Cognito M2M client secret for agent-to-gateway auth",
    });

    // Secrets Manager — store Google API key (conditional)
    if (props.googleApiKey) {
      this.googleApiKeySecret = new secretsmanager.Secret(this, "GoogleApiKeySecret", {
        secretName: "aws-gcp-agents/google-api-key",
        secretStringValue: cdk.SecretValue.unsafePlainText(props.googleApiKey),
        description: "Google API key for Gemini agents",
      });
    }

    // Discovery URL for JWT validation
    const discoveryUrl = `https://cognito-idp.${this.region}.amazonaws.com/${this.userPool.userPoolId}/.well-known/openid-configuration`;

    // Gateway with Cognito JWT authorizer
    this.gateway = new Gateway(this, "AgentCoreGateway", {
      gatewayName: "aws-gcp-agents-gateway",
      description: "AgentCore Gateway for AWS-GCP agent interoperability demo",
      authorizerConfiguration: GatewayAuthorizer.usingCognito({
        userPool: this.userPool,
        allowedClients: [this.machineClient],
      }),
      // Default: no debug exceptions (GatewayExceptionLevel.DEBUG removed for production)
    });

    // Grant Gateway role permissions for workload identity (needed for MCP server targets)
    // Gateway execution role — per https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-MCPservers.html
    this.gateway.role.addToPrincipalPolicy(
      new iam.PolicyStatement({
        actions: [
          "bedrock-agentcore:CreateWorkloadIdentity",
          "bedrock-agentcore:GetWorkloadAccessToken",
          "bedrock-agentcore:GetResourceOauth2Token",
        ],
        resources: ["*"], // Required per docs — workload identity is account-scoped
      }),
    );
    this.gateway.role.addToPrincipalPolicy(
      new iam.PolicyStatement({
        actions: ["secretsmanager:GetSecretValue"],
        resources: [`arn:aws:secretsmanager:${this.region}:${this.account}:secret:*`],
      }),
    );

    // Weather tool Lambda
    const weatherLambda = new lambda.Function(this, "WeatherLambda", {
      functionName: "aws-gcp-agents-weather-tool",
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: "handler.lambda_handler",
      code: lambda.Code.fromAsset(
        path.join(__dirname, "../../src/lambda-tools/weather")
      ),
      timeout: cdk.Duration.seconds(30),
      memorySize: 256,
    });

    // Calculator tool Lambda
    const calculatorLambda = new lambda.Function(this, "CalculatorLambda", {
      functionName: "aws-gcp-agents-calculator-tool",
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: "handler.lambda_handler",
      code: lambda.Code.fromAsset(
        path.join(__dirname, "../../src/lambda-tools/calculator")
      ),
      timeout: cdk.Duration.seconds(30),
      memorySize: 256,
    });

    // Add Lambda targets to Gateway
    this.gateway.addLambdaTarget("WeatherTarget", {
      gatewayTargetName: "weather-tools",
      description: "Weather information tools",
      lambdaFunction: weatherLambda,
      toolSchema: ToolSchema.fromLocalAsset(
        path.join(__dirname, "../../src/lambda-tools/weather/tool_spec.json")
      ),
    });

    this.gateway.addLambdaTarget("CalculatorTarget", {
      gatewayTargetName: "calculator-tools",
      description: "Calculator tools",
      lambdaFunction: calculatorLambda,
      toolSchema: ToolSchema.fromLocalAsset(
        path.join(__dirname, "../../src/lambda-tools/calculator/tool_spec.json")
      ),
    });

    // Pre-Token-Generation V2 Lambda Trigger
    // Adds email + name claims to access token (not included by default)
    const preTokenGenFn = new lambda.Function(this, "PreTokenGeneration", {
      functionName: "aws-gcp-agents-pre-token-gen",
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: "index.handler",
      timeout: cdk.Duration.seconds(5),
      memorySize: 128,
      code: lambda.Code.fromInline(`
exports.handler = async (event) => {
  const email = event.request.userAttributes.email || '';
  const name = event.request.userAttributes.name || '';
  event.response = {
    claimsAndScopeOverrideDetails: {
      accessTokenGeneration: {
        claimsToAddOrOverride: { email, name },
      },
      idTokenGeneration: {
        claimsToAddOrOverride: { email, name },
      },
    },
  };
  return event;
};
      `),
    });

    this.userPool.addTrigger(
      cognito.UserPoolOperation.PRE_TOKEN_GENERATION_CONFIG,
      preTokenGenFn,
    );

    // Force V2_0 trigger version (CDK defaults to V1_0 which doesn't support accessTokenGeneration)
    const cfnUserPool = this.userPool.node.defaultChild as cdk.CfnResource;
    cfnUserPool.addPropertyOverride(
      "LambdaConfig.PreTokenGenerationConfig.LambdaVersion",
      "V2_0",
    );

    // Outputs
    new cdk.CfnOutput(this, "GatewayId", {
      value: this.gateway.gatewayId,
    });

    new cdk.CfnOutput(this, "GatewayUrl", {
      value: this.gateway.gatewayUrl ?? "pending",
    });

    new cdk.CfnOutput(this, "GatewayArn", {
      value: this.gateway.gatewayArn,
    });

    new cdk.CfnOutput(this, "UserPoolId", {
      value: this.userPool.userPoolId,
    });

    new cdk.CfnOutput(this, "MachineClientId", {
      value: this.machineClient.userPoolClientId,
    });

    new cdk.CfnOutput(this, "FrontendClientId", {
      value: this.frontendClient.userPoolClientId,
    });

    new cdk.CfnOutput(this, "DiscoveryUrl", {
      value: discoveryUrl,
    });

    new cdk.CfnOutput(this, "TokenEndpointUrl", {
      value: `https://${domainPrefix}.auth.${this.region}.amazoncognito.com/oauth2/token`,
    });

    new cdk.CfnOutput(this, "OAuthScopes", {
      value: "aws-gcp-agents-gateway/read aws-gcp-agents-gateway/write",
    });
  }
}
