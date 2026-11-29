import { render } from "@react-email/render";
import type { WeeklyDigestData } from "@goal-tracker/shared";

import { formatSubject } from "./formatDigest.js";
import { WeeklyDigestEmail } from "./WeeklyDigestEmail.js";

export type { WeeklyDigestEmailProps } from "./WeeklyDigestEmail.js";

export interface RenderWeeklyDigestOptions {
  dashboardUrl?: string;
}

export async function renderWeeklyDigest(
  data: WeeklyDigestData,
  options?: RenderWeeklyDigestOptions,
): Promise<{ subject: string; html: string; text: string }> {
  const dashboardUrl = options?.dashboardUrl;
  const emailProps =
    dashboardUrl !== undefined && dashboardUrl.length > 0
      ? { data, dashboardUrl }
      : { data };

  const html = await render(WeeklyDigestEmail(emailProps));
  const text = await render(WeeklyDigestEmail(emailProps), { plainText: true });
  const subject = formatSubject(data);

  return { subject, html, text };
}