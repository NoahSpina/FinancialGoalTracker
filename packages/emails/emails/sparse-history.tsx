import { WeeklyDigestEmail } from "../src/WeeklyDigestEmail.js";
import { sparseHistoryDigest } from "./fixtures.js";

export default function SparseHistoryPreview() {
  return <WeeklyDigestEmail data={sparseHistoryDigest} />;
}