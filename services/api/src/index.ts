import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";

function json(
  statusCode: number,
  body: Record<string, string>,
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  const routeKey =
    event.routeKey ||
    `${event.requestContext.http.method} ${event.rawPath}`;

  switch (routeKey) {
    case "GET /health":
      return json(200, { status: "ok", service: "goal-tracker-api" });
    case "GET /dashboard":
    case "PUT /goals":
      return json(501, { message: "Not implemented yet" });
    default:
      return json(404, { message: "Not found" });
  }
}
