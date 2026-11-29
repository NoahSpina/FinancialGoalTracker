import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { beforeAll, describe, expect, it } from "vitest";
import { loadDeployConfig, uniqueEmails, type GoalTrackerConfig } from "../lib/config.js";
import { GoalTrackerStack } from "../lib/goal-tracker-stack.js";
import { loadEnvFile } from "../lib/load-env.js";
import {
  DAILY_SYNC_CRON,
  DAILY_SYNC_FLEXIBLE_WINDOW_MINUTES,
  FUNCTION_NAMES,
  LOCAL_WEB_ORIGIN,
  SCHEDULE_NAMES,
  SCHEDULE_TIMEZONE,
  SIMPLEFIN_PARAMETER_NAMES,
  SIMPLEFIN_PARAMETER_PATH,
  TABLE_NAME,
  WEEKLY_DIGEST_CRON,
} from "../lib/names.js";

const outdir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../cdk.out");
const cdkContext = loadCdkContext();

const baseConfig: GoalTrackerConfig = {
  partnerAEmail: "partner-a@example.com",
  partnerBEmail: "partner-b@example.com",
  sesFromEmail: "partner-a@example.com",
  enableSchedules: false,
};

const ENV_KEYS = [
  "PARTNER_A_EMAIL",
  "PARTNER_B_EMAIL",
  "SES_FROM_EMAIL",
  "ENABLE_SCHEDULES",
] as const;

describe("deploy config", () => {
  it("deduplicates email identities case-insensitively", () => {
    expect(
      uniqueEmails(["a@example.com", "A@example.com", "b@example.com"]),
    ).toEqual(["a@example.com", "b@example.com"]);
  });

  it("reads partner emails from the environment and defaults the sender and schedules", () => {
    withEnv(
      {
        PARTNER_A_EMAIL: "a@example.com",
        PARTNER_B_EMAIL: "b@example.com",
        SES_FROM_EMAIL: undefined,
        ENABLE_SCHEDULES: undefined,
      },
      () => {
        expect(loadDeployConfig(new App())).toEqual({
          partnerAEmail: "a@example.com",
          partnerBEmail: "b@example.com",
          sesFromEmail: "a@example.com",
          enableSchedules: false,
        });
      },
    );
  });

  it("reads CDK context when the environment is unset", () => {
    withEnv(
      {
        PARTNER_A_EMAIL: undefined,
        PARTNER_B_EMAIL: undefined,
        SES_FROM_EMAIL: undefined,
        ENABLE_SCHEDULES: undefined,
      },
      () => {
        const app = new App({
          context: {
            partnerAEmail: "a@example.com",
            partnerBEmail: "b@example.com",
            sesFromEmail: "digest@example.com",
            enableSchedules: "true",
          },
        });
        expect(loadDeployConfig(app)).toEqual({
          partnerAEmail: "a@example.com",
          partnerBEmail: "b@example.com",
          sesFromEmail: "digest@example.com",
          enableSchedules: true,
        });
      },
    );
  });

  it("rejects a missing partner email", () => {
    withEnv(
      {
        PARTNER_A_EMAIL: undefined,
        PARTNER_B_EMAIL: "b@example.com",
        SES_FROM_EMAIL: undefined,
        ENABLE_SCHEDULES: undefined,
      },
      () => {
        expect(() => loadDeployConfig(new App())).toThrow(/PARTNER_A_EMAIL/);
      },
    );
  });

  it("loads .env without overriding variables already in the environment", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "goal-tracker-env-"));
    const file = path.join(dir, ".env");
    writeFileSync(
      file,
      [
        "PARTNER_A_EMAIL=from-file@example.com",
        "export ENABLE_SCHEDULES=true",
        "# comment",
        "",
      ].join("\n"),
    );
    try {
      withEnv(
        {
          PARTNER_A_EMAIL: "already-set@example.com",
          PARTNER_B_EMAIL: undefined,
          SES_FROM_EMAIL: undefined,
          ENABLE_SCHEDULES: undefined,
        },
        () => {
          loadEnvFile(file);
          expect(process.env.PARTNER_A_EMAIL).toBe("already-set@example.com");
          expect(process.env.ENABLE_SCHEDULES).toBe("true");
        },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

let synthesized: Template | undefined;

describe("GoalTrackerStack", () => {
  beforeAll(() => {
    synthesized = synthesize(baseConfig);
  });

  it("provisions one DynamoDB table at 5 RCU and 5 WCU", () => {
    const current = stackTemplate();
    current.hasResourceProperties("AWS::DynamoDB::Table", {
      TableName: TABLE_NAME,
      BillingMode: "PROVISIONED",
      ProvisionedThroughput: {
        ReadCapacityUnits: 5,
        WriteCapacityUnits: 5,
      },
      KeySchema: [
        { AttributeName: "PK", KeyType: "HASH" },
        { AttributeName: "SK", KeyType: "RANGE" },
      ],
      PointInTimeRecoverySpecification: {
        PointInTimeRecoveryEnabled: false,
      },
    });
    current.resourceCountIs("AWS::DynamoDB::Table", 1);

    const tables = current.findResources("AWS::DynamoDB::Table");
    const table = Object.values(tables)[0];
    expect(table?.DeletionPolicy).toBe("Retain");
    expect(table?.Properties.GlobalSecondaryIndexes).toBeUndefined();
    expect(JSON.stringify(tables)).not.toContain("PAY_PER_REQUEST");
  });

  it("keeps every Lambda out of a VPC", () => {
    const functions = stackTemplate().findResources("AWS::Lambda::Function");
    expect(Object.keys(functions)).toHaveLength(3);
    for (const [id, resource] of Object.entries(functions)) {
      expect(resource.Properties.VpcConfig, id).toBeUndefined();
      expect(resource.Properties.Runtime).toBe("nodejs22.x");
      expect(resource.Properties.Architectures).toEqual(["arm64"]);
    }
  });

  it("does not create Secrets Manager secrets or SSM parameters", () => {
    const current = stackTemplate();
    current.resourceCountIs("AWS::SecretsManager::Secret", 0);
    current.resourceCountIs("AWS::SSM::Parameter", 0);
  });

  it("requires admin-created Cognito users and email sign-in", () => {
    stackTemplate().hasResourceProperties("AWS::Cognito::UserPool", {
      AdminCreateUserConfig: {
        AllowAdminCreateUserOnly: true,
      },
      UsernameAttributes: ["email"],
    });
    const clients = stackTemplate().findResources("AWS::Cognito::UserPoolClient");
    const client = Object.values(clients)[0];
    expect(client?.Properties.GenerateSecret).toBe(false);
    expect(client?.Properties.ExplicitAuthFlows).toEqual(
      expect.arrayContaining(["ALLOW_USER_SRP_AUTH"]),
    );
    expect(client?.Properties.CallbackURLs).toBeUndefined();
    expect(client?.Properties.AllowedOAuthFlows).toBeUndefined();
  });

  it("disables both America/New_York schedules by default", () => {
    const current = stackTemplate();
    current.resourceCountIs("AWS::Scheduler::Schedule", 2);
    current.hasResourceProperties("AWS::Scheduler::Schedule", {
      Name: SCHEDULE_NAMES.dailySync,
      ScheduleExpression: DAILY_SYNC_CRON,
      ScheduleExpressionTimezone: SCHEDULE_TIMEZONE,
      State: "DISABLED",
      FlexibleTimeWindow: {
        Mode: "FLEXIBLE",
        MaximumWindowInMinutes: DAILY_SYNC_FLEXIBLE_WINDOW_MINUTES,
      },
    });
    current.hasResourceProperties("AWS::Scheduler::Schedule", {
      Name: SCHEDULE_NAMES.weeklyDigest,
      ScheduleExpression: WEEKLY_DIGEST_CRON,
      ScheduleExpressionTimezone: SCHEDULE_TIMEZONE,
      State: "DISABLED",
      FlexibleTimeWindow: {
        Mode: "OFF",
      },
    });
  });

  it("enables schedules when enableSchedules is true", () => {
    const enabled = synthesize({ ...baseConfig, enableSchedules: true });
    enabled.hasResourceProperties("AWS::Scheduler::Schedule", {
      Name: SCHEDULE_NAMES.dailySync,
      State: "ENABLED",
    });
    enabled.hasResourceProperties("AWS::Scheduler::Schedule", {
      Name: SCHEDULE_NAMES.weeklyDigest,
      State: "ENABLED",
    });
  });

  it("grants weekly-digest read-only DynamoDB access and scoped SES send", () => {
    const actions = inlineActions(stackTemplate(), FUNCTION_NAMES.weeklyDigest);
    expect(actions).toContain("dynamodb:GetItem");
    expect(actions).toContain("dynamodb:Query");
    expect(actions).toContain("ses:SendEmail");
    expect(actions).not.toContain("dynamodb:PutItem");
    expect(actions).not.toContain("dynamodb:DeleteItem");
    expect(actions).not.toContain("dynamodb:UpdateItem");
    expect(actions).not.toContain("dynamodb:BatchWriteItem");
    expect(actions).not.toContain("ssm:GetParameter");

    const documents = JSON.stringify(policyDocuments(stackTemplate(), FUNCTION_NAMES.weeklyDigest));
    const identities = stackTemplate().findResources("AWS::SES::EmailIdentity");
    expect(Object.keys(identities)).toHaveLength(2);
    for (const logicalId of Object.keys(identities)) {
      expect(documents).toContain(logicalId);
    }
    expect(documents).not.toContain("identity/*");
  });

  it("scopes sync-balances to table writes and the SimpleFIN parameter path", () => {
    const actions = inlineActions(stackTemplate(), FUNCTION_NAMES.syncBalances);
    expect(actions).toEqual(
      expect.arrayContaining([
        "dynamodb:GetItem",
        "dynamodb:Query",
        "dynamodb:PutItem",
        "dynamodb:BatchWriteItem",
        "ssm:GetParameter",
        "ssm:GetParameters",
      ]),
    );
    expect(actions).not.toContain("dynamodb:DeleteItem");
    expect(actions).not.toContain("ses:SendEmail");

    const documents = JSON.stringify(policyDocuments(stackTemplate(), FUNCTION_NAMES.syncBalances));
    expect(documents).toContain(`parameter/${SIMPLEFIN_PARAMETER_PATH}/*`);
    expect(documents).not.toContain("parameter/*");
  });

  it("grants the API table reads and writes without SSM or SES", () => {
    const actions = inlineActions(stackTemplate(), FUNCTION_NAMES.api);
    expect(actions).toEqual(
      expect.arrayContaining([
        "dynamodb:GetItem",
        "dynamodb:Query",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
      ]),
    );
    expect(actions).not.toContain("ssm:GetParameter");
    expect(actions).not.toContain("ses:SendEmail");
  });

  it("blocks public S3 access and attaches a CloudFront origin access control", () => {
    const current = stackTemplate();
    current.hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
    current.hasResourceProperties("AWS::S3::BucketPolicy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Deny",
            Condition: {
              Bool: { "aws:SecureTransport": "false" },
            },
          }),
        ]),
      },
    });
    current.resourceCountIs("AWS::CloudFront::OriginAccessControl", 1);
    current.resourceCountIs("AWS::CloudFront::CloudFrontOriginAccessIdentity", 0);
    current.hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: Match.objectLike({
        DefaultRootObject: "index.html",
        DefaultCacheBehavior: Match.objectLike({
          ViewerProtocolPolicy: "redirect-to-https",
        }),
        Origins: Match.arrayWith([
          Match.objectLike({
            OriginAccessControlId: Match.anyValue(),
            S3OriginConfig: Match.objectLike({
              OriginAccessIdentity: "",
            }),
          }),
        ]),
        CustomErrorResponses: Match.arrayWith([
          Match.objectLike({
            ErrorCode: 403,
            ResponseCode: 200,
            ResponsePagePath: "/index.html",
          }),
          Match.objectLike({
            ErrorCode: 404,
            ResponseCode: 200,
            ResponsePagePath: "/index.html",
          }),
        ]),
      }),
    });
  });

  it("authorizes dashboard and goals and leaves health public", () => {
    const current = stackTemplate();
    const routes = Object.values(current.findResources("AWS::ApiGatewayV2::Route")).map(
      (route) => route.Properties,
    );
    const health = routes.find((route) => route.RouteKey === "GET /health");
    const dashboard = routes.find((route) => route.RouteKey === "GET /dashboard");
    const goalsPut = routes.find((route) => route.RouteKey === "PUT /goals");
    const goalsDelete = routes.find((route) => route.RouteKey === "DELETE /goals/{goalId}");

    expect(health).toBeDefined();
    expect(health?.AuthorizationType ?? "NONE").toBe("NONE");
    expect(health?.AuthorizerId).toBeUndefined();
    expect(dashboard?.AuthorizationType).toBe("JWT");
    expect(dashboard?.AuthorizerId).toBeDefined();
    expect(goalsPut?.AuthorizationType).toBe("JWT");
    expect(goalsPut?.AuthorizerId).toBeDefined();
    expect(goalsDelete?.AuthorizationType).toBe("JWT");
    expect(goalsDelete?.AuthorizerId).toBeDefined();

    current.hasResourceProperties("AWS::ApiGatewayV2::Authorizer", {
      AuthorizerType: "JWT",
      IdentitySource: ["$request.header.Authorization"],
    });
    current.hasResourceProperties("AWS::ApiGatewayV2::Api", {
      CorsConfiguration: Match.objectLike({
        AllowOrigins: Match.arrayWith([LOCAL_WEB_ORIGIN]),
        AllowHeaders: ["Authorization", "Content-Type"],
        AllowMethods: Match.arrayWith(["GET", "PUT", "DELETE", "OPTIONS"]),
      }),
    });
  });

  it("retains two weeks of logs and verifies both partner inboxes", () => {
    const current = stackTemplate();
    const groups = current.findResources("AWS::Logs::LogGroup");
    expect(Object.keys(groups)).toHaveLength(3);
    for (const group of Object.values(groups)) {
      expect(group.Properties.RetentionInDays).toBe(14);
      expect(group.DeletionPolicy).toBe("Delete");
    }
    current.resourceCountIs("AWS::SES::EmailIdentity", 2);
    current.hasResourceProperties("AWS::SES::EmailIdentity", {
      EmailIdentity: "partner-a@example.com",
    });
    current.hasResourceProperties("AWS::SES::EmailIdentity", {
      EmailIdentity: "partner-b@example.com",
    });
  });

  it("passes parameter names to sync-balances and bundles the workspace package", () => {
    stackTemplate().hasResourceProperties("AWS::Lambda::Function", {
      FunctionName: FUNCTION_NAMES.syncBalances,
      Timeout: 30,
      Environment: {
        Variables: Match.objectLike({
          SIMPLEFIN_PARTNER_A_PARAMETER_NAME: SIMPLEFIN_PARAMETER_NAMES.partnerA,
          SIMPLEFIN_PARTNER_B_PARAMETER_NAME: SIMPLEFIN_PARAMETER_NAMES.partnerB,
        }),
      },
    });

    const source = bundledSource(outdir);
    expect(source).toContain("sync.complete");
    expect(source).toContain("BALANCE_SNAPSHOT");
    expect(source).toContain("digest.sent");
    expect(source).toContain("goal-tracker-api");
  });

  it("configures weekly-digest memory, timeout, and digest environment", () => {
    const current = stackTemplate();
    current.hasResourceProperties("AWS::Lambda::Function", {
      FunctionName: FUNCTION_NAMES.weeklyDigest,
      MemorySize: 256,
      Timeout: 30,
      Environment: {
        Variables: Match.objectLike({
          SES_FROM_EMAIL: baseConfig.sesFromEmail,
          PARTNER_A_EMAIL: baseConfig.partnerAEmail,
          PARTNER_B_EMAIL: baseConfig.partnerBEmail,
          DASHBOARD_URL: Match.objectLike({
            "Fn::Join": Match.anyValue(),
          }),
        }),
      },
    });
  });

  it("exports the operator outputs", () => {
    const outputs = stackTemplate().findOutputs("*");
    for (const key of [
      "TableName",
      "ApiUrl",
      "CloudFrontUrl",
      "WebBucketName",
      "UserPoolId",
      "UserPoolClientId",
    ]) {
      expect(outputs[key]).toBeDefined();
    }
  });
});

function synthesize(config: GoalTrackerConfig): Template {
  const app = new App({
    outdir,
    ...(cdkContext ? { context: cdkContext } : {}),
  });
  const stack = new GoalTrackerStack(app, "GoalTracker", {
    env: { account: "000000000000", region: "us-east-1" },
    config,
  });
  return Template.fromStack(stack);
}

function stackTemplate(): Template {
  if (!synthesized) {
    throw new Error("Stack was not synthesized");
  }
  return synthesized;
}

function loadCdkContext(): Record<string, unknown> | undefined {
  const cdkJson = JSON.parse(readFileSync(new URL("../cdk.json", import.meta.url), "utf8")) as {
    context?: Record<string, unknown>;
  };
  return cdkJson.context;
}

function withEnv(
  values: Record<(typeof ENV_KEYS)[number], string | undefined>,
  run: () => void,
): void {
  const previous = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    previous.set(key, process.env[key]);
    const value = values[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    run();
  } finally {
    for (const key of ENV_KEYS) {
      const value = previous.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

interface CloudFormationResource {
  DeletionPolicy?: string;
  Properties: Record<string, unknown>;
}

function inlineActions(template: Template, functionName: string): string[] {
  return policyDocuments(template, functionName).flatMap((document) => {
    const statement = (document as { Statement?: unknown }).Statement;
    const statements = Array.isArray(statement) ? statement : statement ? [statement] : [];
    return statements.flatMap((entry) => {
      const action = (entry as { Action?: unknown }).Action;
      if (typeof action === "string") {
        return [action];
      }
      if (Array.isArray(action)) {
        return action.filter((item): item is string => typeof item === "string");
      }
      return [];
    });
  });
}

function policyDocuments(template: Template, functionName: string): unknown[] {
  const functions = template.findResources("AWS::Lambda::Function");
  const fn = Object.values(functions).find(
    (resource) => resource.Properties.FunctionName === functionName,
  ) as CloudFormationResource | undefined;
  if (!fn) {
    throw new Error(`No Lambda named ${functionName}`);
  }
  const roleId = roleLogicalId(fn.Properties.Role);
  const roles = template.findResources("AWS::IAM::Role");
  const role = roles[roleId] as CloudFormationResource | undefined;
  if (!role) {
    throw new Error(`No IAM role ${roleId} for ${functionName}`);
  }

  const documents: unknown[] = [];
  const inline = role.Properties.Policies as Array<{ PolicyDocument: unknown }> | undefined;
  if (inline) {
    for (const policy of inline) {
      documents.push(policy.PolicyDocument);
    }
  }

  const policies = template.findResources("AWS::IAM::Policy");
  for (const policy of Object.values(policies)) {
    const attached = policy.Properties.Roles as unknown[] | undefined;
    const matches = attached?.some((attachedRole) => {
      return (
        typeof attachedRole === "object" &&
        attachedRole !== null &&
        "Ref" in attachedRole &&
        (attachedRole as { Ref: string }).Ref === roleId
      );
    });
    if (matches) {
      documents.push(policy.Properties.PolicyDocument);
    }
  }
  return documents;
}

function roleLogicalId(role: unknown): string {
  if (role && typeof role === "object" && "Fn::GetAtt" in role) {
    const getAtt = (role as { "Fn::GetAtt": unknown })["Fn::GetAtt"];
    if (Array.isArray(getAtt) && typeof getAtt[0] === "string") {
      return getAtt[0];
    }
  }
  if (role && typeof role === "object" && "Ref" in role) {
    const ref = (role as { Ref: unknown }).Ref;
    if (typeof ref === "string") {
      return ref;
    }
  }
  throw new Error(`Unrecognized Lambda role reference: ${JSON.stringify(role)}`);
}

function bundledSource(directory: string): string {
  if (!existsSync(directory)) {
    return "";
  }
  const chunks: string[] = [];
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) {
      chunks.push(bundledSource(full));
    } else if (entry.endsWith(".js")) {
      chunks.push(readFileSync(full, "utf8"));
    }
  }
  return chunks.join("\n");
}
