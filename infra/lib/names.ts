export const STACK_NAME = "GoalTracker";

export const TABLE_NAME = "goal-tracker";

export const SIMPLEFIN_PARAMETER_PATH = "goal-tracker/simplefin";

export const SIMPLEFIN_PARAMETER_NAMES = {
  partnerA: `/${SIMPLEFIN_PARAMETER_PATH}/partner-a-url`,
  partnerB: `/${SIMPLEFIN_PARAMETER_PATH}/partner-b-url`,
} as const;

export const FUNCTION_NAMES = {
  syncBalances: "goal-tracker-sync-balances",
  weeklyDigest: "goal-tracker-weekly-digest",
  api: "goal-tracker-api",
} as const;

export const SCHEDULE_NAMES = {
  dailySync: "goal-tracker-daily-sync",
  weeklyDigest: "goal-tracker-weekly-digest",
} as const;

export const SCHEDULE_TIMEZONE = "America/New_York";

export const DAILY_SYNC_CRON = "cron(0 7 * * ? *)";

export const WEEKLY_DIGEST_CRON = "cron(0 18 ? * SUN *)";

export const DAILY_SYNC_FLEXIBLE_WINDOW_MINUTES = 15;

export const LOCAL_WEB_ORIGIN = "http://localhost:3000";
