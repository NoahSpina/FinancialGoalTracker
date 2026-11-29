export function isMockMode(): boolean {
  return process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";
}

export function apiBaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_API_URL;
  if (!isMockMode() && (url === undefined || url.length === 0)) {
    throw new Error("NEXT_PUBLIC_API_URL is required when mock mode is off");
  }
  return url?.replace(/\/$/, "") ?? "http://mock.local";
}

export function cognitoConfig(): { userPoolId: string; clientId: string } {
  const userPoolId = process.env.NEXT_PUBLIC_USER_POOL_ID ?? "";
  const clientId = process.env.NEXT_PUBLIC_USER_POOL_CLIENT_ID ?? "";
  if (!isMockMode() && (userPoolId.length === 0 || clientId.length === 0)) {
    throw new Error("NEXT_PUBLIC_USER_POOL_ID and NEXT_PUBLIC_USER_POOL_CLIENT_ID are required");
  }
  return { userPoolId, clientId };
}