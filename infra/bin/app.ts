#!/usr/bin/env node
import { App } from "aws-cdk-lib";
import { loadDeployConfig } from "../lib/config.js";
import { loadEnvFile } from "../lib/load-env.js";
import { GoalTrackerStack } from "../lib/goal-tracker-stack.js";
import { STACK_NAME } from "../lib/names.js";

loadEnvFile();

const app = new App();
const config = loadDeployConfig(app);
const account = nonEmpty(process.env.CDK_DEFAULT_ACCOUNT);
const region = nonEmpty(process.env.CDK_DEFAULT_REGION);

if ((account === undefined) !== (region === undefined)) {
  throw new Error(
    "Set both CDK_DEFAULT_ACCOUNT and CDK_DEFAULT_REGION, or leave both unset.",
  );
}

new GoalTrackerStack(app, STACK_NAME, {
  ...(account !== undefined && region !== undefined ? { env: { account, region } } : {}),
  config,
  description:
    "Always-free skeleton for the financial goal tracker: provisioned DynamoDB, stub Lambdas, SES sandbox, Cognito, HTTP API, and CloudFront.",
});

function nonEmpty(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}
