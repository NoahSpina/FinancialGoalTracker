import { GetParametersCommand, type SSMClient } from "@aws-sdk/client-ssm";

import type { Logger } from "./logger.js";
import { redactText, registerSecret } from "./redact.js";

export type PartnerId = "partner_a" | "partner_b";

export interface PartnerCredential {
  partner: PartnerId;
  parameterName: string;
  accessUrl: string;
}

export interface SsmEnv {
  partnerAParameterName: string;
  partnerBParameterName: string;
}

const PARTNERS: PartnerId[] = ["partner_a", "partner_b"];

export async function loadPartnerCredentials(
  ssmClient: Pick<SSMClient, "send">,
  env: SsmEnv,
  logger: Logger,
): Promise<PartnerCredential[]> {
  const namesByPartner: Array<{ partner: PartnerId; name: string }> = [];
  const names: string[] = [];

  for (const partner of PARTNERS) {
    const name =
      partner === "partner_a" ? env.partnerAParameterName : env.partnerBParameterName;
    if (name.length > 0) {
      namesByPartner.push({ partner, name });
      names.push(name);
    }
  }

  if (names.length === 0) {
    throw new Error("No SimpleFIN parameter names configured");
  }

  let response;
  try {
    response = await ssmClient.send(
      new GetParametersCommand({
        Names: names,
        WithDecryption: true,
      }),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(redactText(`Failed to load SimpleFIN parameters: ${message}`));
  }

  const valuesByName = new Map<string, string>();
  for (const param of response.Parameters ?? []) {
    const value = param.Value;
    if (param.Name !== undefined && value !== undefined && value.length > 0) {
      valuesByName.set(param.Name, value);
      registerSecret(value);
    }
  }

  for (const invalid of response.InvalidParameters ?? []) {
    logger.warn({ event: "ssm.parameter_missing", parameterName: invalid });
  }

  const credentials: PartnerCredential[] = [];
  for (const { partner, name } of namesByPartner) {
    const accessUrl = valuesByName.get(name);
    if (accessUrl === undefined) {
      continue;
    }
    credentials.push({ partner, parameterName: name, accessUrl });
  }

  if (credentials.length === 0) {
    throw new Error("No SimpleFIN credentials found in Parameter Store");
  }

  return credentials;
}