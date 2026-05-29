/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_REGION: string;
  readonly VITE_COGNITO_DOMAIN: string;
  readonly VITE_FRONTEND_CLIENT_ID: string;
  readonly VITE_BEDROCK_ARN: string;
  readonly VITE_GEMINI_ARN: string;
  readonly VITE_STRANDS_BEDROCK_ARN: string;
  readonly VITE_STRANDS_GEMINI_ARN: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
