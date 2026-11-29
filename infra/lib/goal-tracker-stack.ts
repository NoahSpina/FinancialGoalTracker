import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CfnOutput,
  Duration,
  RemovalPolicy,
  Stack,
  type StackProps,
} from "aws-cdk-lib";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import { S3BucketOrigin } from "aws-cdk-lib/aws-cloudfront-origins";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import * as ses from "aws-cdk-lib/aws-ses";
import type { Construct } from "constructs";
import { uniqueEmails, type GoalTrackerConfig } from "./config.js";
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
} from "./names.js";

export interface GoalTrackerStackProps extends StackProps {
  readonly config: GoalTrackerConfig;
}

interface StubFunctions {
  readonly syncBalances: NodejsFunction;
  readonly weeklyDigest: NodejsFunction;
  readonly api: NodejsFunction;
}

const repoRoot = workspaceRoot();

export class GoalTrackerStack extends Stack {
  constructor(scope: Construct, id: string, props: GoalTrackerStackProps) {
    super(scope, id, props);
    const { config } = props;

    const table = this.createTable();
    const functions = this.createFunctions(table, config);
    const identities = this.createEmailIdentities(config);
    this.grantPermissions(table, functions, identities);
    this.createSchedules(functions, config.enableSchedules);
    const frontend = this.createFrontend();
    functions.weeklyDigest.addEnvironment(
      "DASHBOARD_URL",
      `https://${frontend.distribution.distributionDomainName}`,
    );
    const httpApi = this.createHttpApi(functions.api, frontend.distribution);
    this.createOutputs(table, httpApi, frontend);
  }

  private createTable(): dynamodb.Table {
    // Provisioned 5/5 stays inside the always-free 25 RCU/WCU tier. PITR is off.
    const table = new dynamodb.Table(this, "Table", {
      tableName: TABLE_NAME,
      partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PROVISIONED,
      readCapacity: 5,
      writeCapacity: 5,
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: false,
      },
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const cfnTable = table.node.defaultChild as dynamodb.CfnTable;
    cfnTable.billingMode = dynamodb.BillingMode.PROVISIONED;
    return table;
  }

  private createFunctions(table: dynamodb.Table, config: GoalTrackerConfig): StubFunctions {
    const tableName = table.tableName;
    return {
      syncBalances: this.createFunction("SyncBalances", {
        functionName: FUNCTION_NAMES.syncBalances,
        entry: serviceEntry("sync-balances"),
        description: "Daily SimpleFIN balance sync.",
        timeout: Duration.seconds(30),
        environment: {
          TABLE_NAME: tableName,
          SIMPLEFIN_PARTNER_A_PARAMETER_NAME: SIMPLEFIN_PARAMETER_NAMES.partnerA,
          SIMPLEFIN_PARTNER_B_PARAMETER_NAME: SIMPLEFIN_PARAMETER_NAMES.partnerB,
        },
      }),
      weeklyDigest: this.createFunction("WeeklyDigest", {
        functionName: FUNCTION_NAMES.weeklyDigest,
        entry: serviceEntry("weekly-digest"),
        description: "Weekly digest email with goal progress and deposit alerts.",
        timeout: Duration.seconds(30),
        memorySize: 256,
        environment: {
          TABLE_NAME: tableName,
          SES_FROM_EMAIL: config.sesFromEmail,
          PARTNER_A_EMAIL: config.partnerAEmail,
          PARTNER_B_EMAIL: config.partnerBEmail,
        },
      }),
      api: this.createFunction("Api", {
        functionName: FUNCTION_NAMES.api,
        entry: serviceEntry("api"),
        description: "HTTP API for health, dashboard, and goals.",
        environment: {
          TABLE_NAME: tableName,
        },
      }),
    };
  }

  private createFunction(
    id: string,
    props: {
      readonly functionName: string;
      readonly entry: string;
      readonly description: string;
      readonly environment: Record<string, string>;
      readonly timeout?: Duration;
      readonly memorySize?: number;
    },
  ): NodejsFunction {
    const logGroup = new logs.LogGroup(this, `${id}LogGroup`, {
      logGroupName: `/aws/lambda/${props.functionName}`,
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    return new NodejsFunction(this, id, {
      functionName: props.functionName,
      description: props.description,
      entry: props.entry,
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: props.memorySize ?? 128,
      timeout: props.timeout ?? Duration.seconds(10),
      logGroup,
      environment: props.environment,
      projectRoot: repoRoot,
      depsLockFilePath: path.join(repoRoot, "pnpm-lock.yaml"),
      bundling: {
        forceDockerBundling: false,
        format: OutputFormat.CJS,
        target: "node22",
        minify: false,
        sourceMap: true,
      },
    });
  }

  private createEmailIdentities(config: GoalTrackerConfig): ses.EmailIdentity[] {
    return uniqueEmails([
      config.partnerAEmail,
      config.partnerBEmail,
      config.sesFromEmail,
    ]).map(
      (email) =>
        new ses.EmailIdentity(this, emailConstructId(email), {
          identity: ses.Identity.email(email),
        }),
    );
  }

  private grantPermissions(
    table: dynamodb.Table,
    functions: StubFunctions,
    identities: readonly ses.EmailIdentity[],
  ): void {
    table.grant(
      functions.syncBalances,
      "dynamodb:GetItem",
      "dynamodb:Query",
      "dynamodb:PutItem",
      "dynamodb:BatchWriteItem",
    );
    // CloudFormation cannot create SSM SecureString values. Pass names only.
    functions.syncBalances.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "ReadSimpleFinParameters",
        actions: ["ssm:GetParameter", "ssm:GetParameters"],
        resources: [
          this.formatArn({
            service: "ssm",
            resource: "parameter",
            resourceName: `${SIMPLEFIN_PARAMETER_PATH}/*`,
          }),
        ],
      }),
    );

    table.grant(functions.weeklyDigest, "dynamodb:GetItem", "dynamodb:Query");
    functions.weeklyDigest.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "SendDigestEmail",
        actions: ["ses:SendEmail"],
        resources: identities.map((identity) => identity.emailIdentityArn),
      }),
    );

    table.grant(
      functions.api,
      "dynamodb:GetItem",
      "dynamodb:Query",
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
    );
  }

  private createSchedules(functions: StubFunctions, enableSchedules: boolean): void {
    // Disabled until ENABLE_SCHEDULES=true so Phase 2 stubs do not run on a timer.
    const state = enableSchedules ? "ENABLED" : "DISABLED";

    this.createSchedule("DailySyncSchedule", {
      name: SCHEDULE_NAMES.dailySync,
      description: "Daily balance sync at 07:00 America/New_York.",
      scheduleExpression: DAILY_SYNC_CRON,
      state,
      flexibleTimeWindow: {
        mode: "FLEXIBLE",
        maximumWindowInMinutes: DAILY_SYNC_FLEXIBLE_WINDOW_MINUTES,
      },
      target: functions.syncBalances,
    });

    this.createSchedule("WeeklyDigestSchedule", {
      name: SCHEDULE_NAMES.weeklyDigest,
      description: "Sunday digest at 18:00 America/New_York.",
      scheduleExpression: WEEKLY_DIGEST_CRON,
      state,
      flexibleTimeWindow: { mode: "OFF" },
      target: functions.weeklyDigest,
    });
  }

  private createSchedule(
    id: string,
    props: {
      readonly name: string;
      readonly description: string;
      readonly scheduleExpression: string;
      readonly state: "ENABLED" | "DISABLED";
      readonly flexibleTimeWindow: scheduler.CfnSchedule.FlexibleTimeWindowProperty;
      readonly target: lambda.IFunction;
    },
  ): void {
    const role = new iam.Role(this, `${id}Role`, {
      assumedBy: new iam.ServicePrincipal("scheduler.amazonaws.com"),
      description: `Invokes ${props.name}.`,
    });
    props.target.grantInvoke(role);

    new scheduler.CfnSchedule(this, id, {
      name: props.name,
      description: props.description,
      scheduleExpression: props.scheduleExpression,
      scheduleExpressionTimezone: SCHEDULE_TIMEZONE,
      state: props.state,
      flexibleTimeWindow: props.flexibleTimeWindow,
      target: {
        arn: props.target.functionArn,
        roleArn: role.roleArn,
        retryPolicy: {
          maximumRetryAttempts: 2,
        },
      },
    });
  }

  private createFrontend(): { bucket: s3.Bucket; distribution: cloudfront.Distribution } {
    const bucket = new s3.Bucket(this, "WebBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const distribution = new cloudfront.Distribution(this, "WebDistribution", {
      comment: "goal-tracker static web",
      defaultRootObject: "index.html",
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      errorResponses: [
        {
          httpStatus: 403,
          responseHttpStatus: 200,
          responsePagePath: "/index.html",
          ttl: Duration.seconds(0),
        },
        {
          httpStatus: 404,
          responseHttpStatus: 200,
          responsePagePath: "/index.html",
          ttl: Duration.seconds(0),
        },
      ],
    });

    return { bucket, distribution };
  }

  private createHttpApi(
    apiFunction: NodejsFunction,
    distribution: cloudfront.Distribution,
  ): apigwv2.HttpApi {
    const userPool = new cognito.UserPool(this, "UserPool", {
      userPoolName: "goal-tracker",
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      autoVerify: { email: true },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const userPoolClient = userPool.addClient("WebClient", {
      userPoolClientName: "goal-tracker-web",
      generateSecret: false,
      disableOAuth: true,
      authFlows: { userSrp: true },
      preventUserExistenceErrors: true,
    });

    const httpApi = new apigwv2.HttpApi(this, "HttpApi", {
      apiName: "goal-tracker",
      corsPreflight: {
        allowHeaders: ["Authorization", "Content-Type"],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.PUT,
          apigwv2.CorsHttpMethod.DELETE,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowOrigins: [LOCAL_WEB_ORIGIN, `https://${distribution.distributionDomainName}`],
        maxAge: Duration.hours(1),
      },
    });

    const authorizer = new HttpUserPoolAuthorizer("CognitoAuthorizer", userPool, {
      userPoolClients: [userPoolClient],
    });
    const integration = new HttpLambdaIntegration("ApiIntegration", apiFunction);

    httpApi.addRoutes({
      path: "/health",
      methods: [apigwv2.HttpMethod.GET],
      integration,
    });
    httpApi.addRoutes({
      path: "/dashboard",
      methods: [apigwv2.HttpMethod.GET],
      integration,
      authorizer,
    });
    httpApi.addRoutes({
      path: "/goals",
      methods: [apigwv2.HttpMethod.PUT],
      integration,
      authorizer,
    });
    httpApi.addRoutes({
      path: "/goals/{goalId}",
      methods: [apigwv2.HttpMethod.DELETE],
      integration,
      authorizer,
    });

    new CfnOutput(this, "UserPoolId", {
      value: userPool.userPoolId,
      description: "Cognito user pool for the two partners.",
    });
    new CfnOutput(this, "UserPoolClientId", {
      value: userPoolClient.userPoolClientId,
      description: "Public web client. No client secret. SRP auth.",
    });

    return httpApi;
  }

  private createOutputs(
    table: dynamodb.Table,
    httpApi: apigwv2.HttpApi,
    frontend: { bucket: s3.Bucket; distribution: cloudfront.Distribution },
  ): void {
    new CfnOutput(this, "TableName", {
      value: table.tableName,
      description: "DynamoDB single-table name.",
    });
    new CfnOutput(this, "ApiUrl", {
      value: httpApi.apiEndpoint,
      description: "HTTP API endpoint.",
    });
    new CfnOutput(this, "CloudFrontUrl", {
      value: `https://${frontend.distribution.distributionDomainName}`,
      description: "HTTPS URL for the static web app.",
    });
    new CfnOutput(this, "WebBucketName", {
      value: frontend.bucket.bucketName,
      description: "Private bucket for the Next.js static export.",
    });
  }
}

function emailConstructId(email: string): string {
  return `EmailIdentity${email.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
}

function serviceEntry(service: string): string {
  const entry = path.join(repoRoot, "services", service, "src", "index.ts");
  if (!existsSync(entry)) {
    throw new Error(`Lambda entry not found: ${entry}`);
  }
  return entry;
}

function workspaceRoot(): string {
  const starts = [path.dirname(fileURLToPath(import.meta.url)), process.cwd()];
  for (const start of starts) {
    let current = start;
    for (;;) {
      if (existsSync(path.join(current, "pnpm-workspace.yaml"))) {
        return current;
      }
      const parent = path.dirname(current);
      if (parent === current) {
        break;
      }
      current = parent;
    }
  }
  throw new Error("Could not find pnpm-workspace.yaml from the infra package.");
}
