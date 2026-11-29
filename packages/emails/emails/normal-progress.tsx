import { WeeklyDigestEmail } from "../src/WeeklyDigestEmail.js";
import { normalProgressDigest } from "./fixtures.js";

export default function NormalProgressPreview() {
  return <WeeklyDigestEmail data={normalProgressDigest} dashboardUrl="https://example.invalid" />;
}