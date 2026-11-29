import { SendEmailCommand, type SESClient } from "@aws-sdk/client-ses";

export interface DigestMessage {
  subject: string;
  html: string;
  text: string;
}

export interface SendDigestOptions {
  fromEmail: string;
  toEmails: readonly string[];
  message: DigestMessage;
}

export async function sendDigestEmail(
  sesClient: Pick<SESClient, "send">,
  options: SendDigestOptions,
): Promise<string> {
  const recipients = dedupeEmails(options.toEmails);
  const result = await sesClient.send(
    new SendEmailCommand({
      Source: options.fromEmail,
      Destination: {
        ToAddresses: recipients,
      },
      Message: {
        Subject: {
          Charset: "UTF-8",
          Data: options.message.subject,
        },
        Body: {
          Html: {
            Charset: "UTF-8",
            Data: options.message.html,
          },
          Text: {
            Charset: "UTF-8",
            Data: options.message.text,
          },
        },
      },
    }),
  );

  const messageId = result.MessageId;
  if (messageId === undefined || messageId.length === 0) {
    throw new Error("SES SendEmail did not return a MessageId");
  }
  return messageId;
}

export function dedupeEmails(emails: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const email of emails) {
    const key = email.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(email);
  }
  return out;
}