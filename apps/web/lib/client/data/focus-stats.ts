import { keys, queryClient } from "../cache";
import { isDemo } from "../demo";
import { getSupabase } from "../supabase";

export interface FocusTotals {
  today: string;
  today_minutes: number;
  total_minutes: number;
  streak_days: number;
  days: { date: string; minutes: number }[];
}

/** The chart, the streak and the totals, counted by the database over the last 30 days. */
export const focusStats = {
  queryKey: keys.focusStats(30),
  queryFn: async (): Promise<FocusTotals> => {
    if (isDemo()) return queryClient.getQueryData<FocusTotals>(keys.focusStats(30))!;
    const { data, error } = await (await getSupabase()).rpc("sp_focus_stats", { p_days: 30 });
    if (error) throw Object.assign(new Error(error.message), error);
    return data as unknown as FocusTotals;
  },
  staleTime: 60_000,
};
