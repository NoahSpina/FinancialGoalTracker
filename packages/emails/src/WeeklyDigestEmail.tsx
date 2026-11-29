import {
  Body,
  Button,
  Column,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Preview,
  Row,
  Section,
  Text,
} from "@react-email/components";

import {
  BucketEnum,
  formatCents,
  type Bucket,
  type DigestGoal,
  type MissingDepositAlert,
  type WeeklyDigestData,
} from "@goal-tracker/shared";

import {
  formatDeltaLabel,
  formatPreheader,
  projectionBadgeColors,
  projectionBadgeLabel,
} from "./formatDigest.js";

export interface WeeklyDigestEmailProps {
  data: WeeklyDigestData;
  dashboardUrl?: string;
}

const BUCKET_LABELS: Record<Bucket, string> = {
  house: "House",
  travel: "Travel",
  emergency: "Emergency",
  checking: "Checking",
  retirement: "Retirement",
};

export function WeeklyDigestEmail({ data, dashboardUrl }: WeeklyDigestEmailProps) {
  const showCta = dashboardUrl !== undefined && dashboardUrl.length > 0;
  const householdDelta7 = formatDeltaLabel(data.delta7d);

  return (
    <Html>
      <Head />
      <Preview>{formatPreheader(data)}</Preview>
      <Body style={body}>
        <Container style={container}>
          <Heading style={h1}>Weekly Goal Update</Heading>
          <Text style={muted}>As of {data.asOfDate}</Text>

          <Section style={summaryBox}>
            <Text style={summaryLine}>
              <strong>Total savings:</strong> {formatCents(data.combinedTotalCents)}
            </Text>
            <Text style={summaryLine}>
              <strong>7-day change:</strong> {householdDelta7}
            </Text>
            <Text style={summaryLine}>
              <strong>90-day pace:</strong> {formatCents(Math.round(data.velocity90d.monthlyCents))}/mo
            </Text>
          </Section>

          {data.goals.map((goal) => (
            <GoalCard key={goal.goalId} goal={goal} />
          ))}

          <Section style={section}>
            <Heading as="h2" style={h2}>
              By bucket
            </Heading>
            <table style={table} cellPadding={0} cellSpacing={0} width="100%">
              <tbody>
                {fillBucketTotals(data).map((row) => (
                  <tr key={row.bucket}>
                    <td style={tdLabel}>{BUCKET_LABELS[row.bucket]}</td>
                    <td style={tdAmount}>{formatCents(row.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>

          {data.missingDepositAlerts.length > 0 ? (
            <Section style={alertSection}>
              <Heading as="h2" style={alertHeading}>
                Missing deposit alerts
              </Heading>
              {data.missingDepositAlerts.map((alert) => (
                <AlertRow key={`${alert.accountId}-${alert.expectedDate}`} alert={alert} />
              ))}
            </Section>
          ) : null}

          {showCta ? (
            <Section style={ctaSection}>
              <Button href={dashboardUrl} style={button}>
                Open Dashboard
              </Button>
            </Section>
          ) : null}

          <Hr style={hr} />
          <Text style={footer}>Financial Goal Tracker — weekly summary</Text>
        </Container>
      </Body>
    </Html>
  );
}

function GoalCard({ goal }: { goal: DigestGoal }) {
  const barWidth = Math.min(100, Math.max(0, goal.percentComplete));
  const badge = projectionBadgeColors(goal.projectionStatus);

  return (
    <Section style={goalCard}>
      <Row>
        <Column>
          <Heading as="h3" style={h3}>
            {goal.name}
          </Heading>
        </Column>
        <Column align="right">
          <Text
            style={{
              ...badgeStyle,
              backgroundColor: badge.background,
              color: badge.color,
            }}
          >
            {projectionBadgeLabel(goal.projectionStatus)}
          </Text>
        </Column>
      </Row>

      <Text style={goalAmount}>
        {formatCents(goal.currentCents)} of {formatCents(goal.targetCents)} ({goal.percentComplete}%)
      </Text>

      <table style={progressOuter} cellPadding={0} cellSpacing={0} width="100%">
        <tbody>
          <tr>
            <td style={progressTrack}>
              <table cellPadding={0} cellSpacing={0} width={`${barWidth}%`}>
                <tbody>
                  <tr>
                    <td style={progressFill} />
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
        </tbody>
      </table>

      <Text style={detailLine}>
        <strong>7 days:</strong> {formatDeltaLabel(goal.delta7d)}
      </Text>
      <Text style={detailLine}>
        <strong>30 days:</strong> {formatDeltaLabel(goal.delta30d)}
      </Text>
      <Text style={detailLine}>
        <strong>90-day pace:</strong> {formatCents(Math.round(goal.velocity90d.monthlyCents))}/mo
      </Text>
      <Text style={detailLine}>
        <strong>Projected:</strong> {goal.projectedCompletionDate ?? "—"} (target {goal.targetDate})
        {goal.daysRemaining !== null ? ` · ${String(goal.daysRemaining)} days left` : ""}
      </Text>
    </Section>
  );
}

function AlertRow({ alert }: { alert: MissingDepositAlert }) {
  return (
    <Text style={alertLine} key={alert.accountId}>
      {alert.displayName}: expected {formatCents(alert.expectedAmountCents)} by {alert.expectedDate}
    </Text>
  );
}

function fillBucketTotals(data: WeeklyDigestData): Array<{ bucket: Bucket; totalCents: number }> {
  const byBucket = new Map(data.combinedBucketTotals.map((row) => [row.bucket, row.totalCents]));
  return BucketEnum.options.map((bucket) => ({
    bucket,
    totalCents: byBucket.get(bucket) ?? 0,
  }));
}

const body: React.CSSProperties = {
  backgroundColor: "#f6f9fc",
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Ubuntu, sans-serif',
  margin: 0,
  padding: "24px 0",
};

const container: React.CSSProperties = {
  backgroundColor: "#ffffff",
  borderRadius: "8px",
  margin: "0 auto",
  maxWidth: "480px",
  padding: "24px",
};

const h1: React.CSSProperties = {
  color: "#1a1a1a",
  fontSize: "22px",
  fontWeight: 700,
  margin: "0 0 4px",
};

const h2: React.CSSProperties = {
  color: "#1a1a1a",
  fontSize: "16px",
  fontWeight: 600,
  margin: "0 0 12px",
};

const h3: React.CSSProperties = {
  color: "#1a1a1a",
  fontSize: "15px",
  fontWeight: 600,
  margin: "0",
};

const muted: React.CSSProperties = {
  color: "#6b7280",
  fontSize: "14px",
  margin: "0 0 20px",
};

const summaryBox: React.CSSProperties = {
  backgroundColor: "#f9fafb",
  borderRadius: "6px",
  marginBottom: "20px",
  padding: "12px 14px",
};

const summaryLine: React.CSSProperties = {
  color: "#374151",
  fontSize: "14px",
  lineHeight: "22px",
  margin: "0",
};

const section: React.CSSProperties = {
  marginBottom: "20px",
};

const goalCard: React.CSSProperties = {
  borderColor: "#e5e7eb",
  borderStyle: "solid",
  borderWidth: "1px",
  borderRadius: "6px",
  marginBottom: "16px",
  padding: "14px",
};

const goalAmount: React.CSSProperties = {
  color: "#111827",
  fontSize: "14px",
  margin: "8px 0 10px",
};

const progressOuter: React.CSSProperties = {
  marginBottom: "12px",
  width: "100%",
};

const progressTrack: React.CSSProperties = {
  backgroundColor: "#e5e7eb",
  borderRadius: "4px",
  height: "8px",
  overflow: "hidden",
  width: "100%",
};

const progressFill: React.CSSProperties = {
  backgroundColor: "#2563eb",
  height: "8px",
  lineHeight: "8px",
  width: "100%",
};

const detailLine: React.CSSProperties = {
  color: "#4b5563",
  fontSize: "13px",
  lineHeight: "20px",
  margin: "0",
};

const table: React.CSSProperties = {
  fontSize: "14px",
  width: "100%",
};

const tdLabel: React.CSSProperties = {
  color: "#374151",
  padding: "4px 0",
};

const tdAmount: React.CSSProperties = {
  color: "#111827",
  fontWeight: 600,
  padding: "4px 0",
  textAlign: "right",
};

const badgeStyle: React.CSSProperties = {
  borderRadius: "4px",
  display: "inline-block",
  fontSize: "12px",
  fontWeight: 600,
  margin: 0,
  padding: "4px 8px",
};

const alertSection: React.CSSProperties = {
  backgroundColor: "#fffbeb",
  borderColor: "#fcd34d",
  borderRadius: "6px",
  borderStyle: "solid",
  borderWidth: "1px",
  marginBottom: "20px",
  padding: "12px 14px",
};

const alertHeading: React.CSSProperties = {
  ...h2,
  color: "#92400e",
  fontSize: "15px",
};

const alertLine: React.CSSProperties = {
  color: "#78350f",
  fontSize: "13px",
  lineHeight: "20px",
  margin: "4px 0",
};

const ctaSection: React.CSSProperties = {
  marginBottom: "16px",
  textAlign: "center",
};

const button: React.CSSProperties = {
  backgroundColor: "#2563eb",
  borderRadius: "6px",
  color: "#ffffff",
  display: "inline-block",
  fontSize: "14px",
  fontWeight: 600,
  padding: "12px 24px",
  textDecoration: "none",
};

const hr: React.CSSProperties = {
  borderColor: "#e5e7eb",
  margin: "16px 0",
};

const footer: React.CSSProperties = {
  color: "#9ca3af",
  fontSize: "12px",
  margin: 0,
  textAlign: "center",
};