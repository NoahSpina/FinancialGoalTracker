# Goal tracker infrastructure

AWS CDK app for the always-free skeleton: one provisioned DynamoDB table, three stub Lambdas, SES sandbox identities, a Cognito user pool, an HTTP API, and a private S3 + CloudFront site.

Schedules are created in the `DISABLED` state unless `ENABLE_SCHEDULES=true`. Leave that false until the sync and digest handlers are real.

Partner addresses and the AWS account id come from the environment or CDK context. They are not stored in git.

## Configure

From `infra/`:

```bash
cp .env.example .env
```

Edit `.env`:

```bash
PARTNER_A_EMAIL=partner-a@example.com
PARTNER_B_EMAIL=partner-b@example.com
# SES_FROM_EMAIL defaults to PARTNER_A_EMAIL.
ENABLE_SCHEDULES=false
```

`cdk synth` and `cdk deploy` load `infra/.env` and do not override variables already exported in the shell. The same values can be passed as context:

```bash
pnpm exec cdk deploy \
  -c partnerAEmail="$PARTNER_A_EMAIL" \
  -c partnerBEmail="$PARTNER_B_EMAIL" \
  -c enableSchedules=false
```

Synthesize locally without AWS credentials:

```bash
PARTNER_A_EMAIL=partner-a@example.com \
PARTNER_B_EMAIL=partner-b@example.com \
ENABLE_SCHEDULES=false \
CDK_DEFAULT_ACCOUNT=000000000000 \
CDK_DEFAULT_REGION=us-east-1 \
pnpm --filter infra synth
```

## One-time setup

Run these from `infra/` after `.env` exists. Use the same region as the stack. `us-east-1` matches a typical SES sandbox setup.

```bash
set -a
source .env
set +a
export AWS_REGION="${AWS_REGION:-us-east-1}"
export AWS_DEFAULT_REGION="$AWS_REGION"
```

### 1. Bootstrap and deploy

Bootstrap once per account and region:

```bash
pnpm exec cdk bootstrap
pnpm exec cdk deploy
```

Deploy prints `TableName`, `ApiUrl`, `CloudFrontUrl`, `WebBucketName`, `UserPoolId`, and `UserPoolClientId`. Read them again with:

```bash
aws cloudformation describe-stacks \
  --stack-name GoalTracker \
  --region "$AWS_REGION" \
  --query "Stacks[0].Outputs[].[OutputKey,OutputValue]" \
  --output table
```

### 2. Create the two Cognito users

Self-signup is off. Create one user per partner. Cognito emails a temporary password.

```bash
USER_POOL_ID=$(aws cloudformation describe-stacks \
  --stack-name GoalTracker \
  --region "$AWS_REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue" \
  --output text)

aws cognito-idp admin-create-user \
  --user-pool-id "$USER_POOL_ID" \
  --username "$PARTNER_A_EMAIL" \
  --user-attributes Name=email,Value="$PARTNER_A_EMAIL" Name=email_verified,Value=true \
  --desired-delivery-mediums EMAIL \
  --region "$AWS_REGION"

aws cognito-idp admin-create-user \
  --user-pool-id "$USER_POOL_ID" \
  --username "$PARTNER_B_EMAIL" \
  --user-attributes Name=email,Value="$PARTNER_B_EMAIL" Name=email_verified,Value=true \
  --desired-delivery-mediums EMAIL \
  --region "$AWS_REGION"
```

### 3. Confirm the SES addresses

Deploy creates an SES email identity for each partner (and for `SES_FROM_EMAIL` when it is a different address). Open both inboxes and click the Amazon SES verification link. The account stays in the SES sandbox, so mail can only be sent between these verified addresses.

### 4. Store the SimpleFIN access URLs

CloudFormation cannot write `SecureString` parameters, so create them after deploy. The prompts do not echo, which keeps the access URLs out of shell history. The sync Lambda receives only these names:

- `/goal-tracker/simplefin/partner-a-url`
- `/goal-tracker/simplefin/partner-b-url`

```bash
read -r -s -p "Partner A SimpleFIN access URL: " SIMPLEFIN_PARTNER_A_URL
echo
aws ssm put-parameter \
  --name "/goal-tracker/simplefin/partner-a-url" \
  --description "SimpleFIN access URL for partner A" \
  --type SecureString \
  --value "$SIMPLEFIN_PARTNER_A_URL" \
  --region "$AWS_REGION"
unset SIMPLEFIN_PARTNER_A_URL

read -r -s -p "Partner B SimpleFIN access URL: " SIMPLEFIN_PARTNER_B_URL
echo
aws ssm put-parameter \
  --name "/goal-tracker/simplefin/partner-b-url" \
  --description "SimpleFIN access URL for partner B" \
  --type SecureString \
  --value "$SIMPLEFIN_PARTNER_B_URL" \
  --region "$AWS_REGION"
unset SIMPLEFIN_PARTNER_B_URL

aws ssm describe-parameters \
  --parameter-filters "Key=Name,Values=/goal-tracker/simplefin/partner-a-url,/goal-tracker/simplefin/partner-b-url" \
  --query "Parameters[].Name" \
  --output text \
  --region "$AWS_REGION"
```

Re-running `put-parameter` after the first create needs `--overwrite`.

## What deploy keeps

The DynamoDB table, the web bucket, and the Cognito user pool use `RemovalPolicy.RETAIN`. CloudWatch log groups are deleted with the stack and expire after 14 days. EventBridge schedules stay disabled until you deploy again with `ENABLE_SCHEDULES=true`.
