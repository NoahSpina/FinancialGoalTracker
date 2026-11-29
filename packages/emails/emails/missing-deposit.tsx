import { WeeklyDigestEmail } from "../src/WeeklyDigestEmail.js";
import { missingDepositDigest } from "./fixtures.js";

export default function MissingDepositPreview() {
  return <WeeklyDigestEmail data={missingDepositDigest} dashboardUrl="https://example.invalid" />;
}