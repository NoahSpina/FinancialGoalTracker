import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";

export function jsonResponse(
  statusCode: number,
  body: unknown,
  options?: { private?: boolean },
): APIGatewayProxyStructuredResultV2 {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options?.private === true) {
    headers["Cache-Control"] = "no-store";
  }
  return {
    statusCode,
    headers,
    body: JSON.stringify(body),
  };
}