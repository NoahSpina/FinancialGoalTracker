export async function handler(): Promise<{ ok: true; stub: true }> {
  console.log(JSON.stringify({ event: "weekly_digest_stub" }));
  return { ok: true, stub: true };
}
