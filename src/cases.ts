export const journeys = ["remove", "filter", "preview"] as const;
export const mutations = [
  {
    task: "remove",
    version: "cancel-deletes",
    step: 3,
    error: "Missing button: Remove Quiet Systems",
  },
  { task: "remove", version: "noop", step: 5, error: "Unexpected button: Remove Quiet Systems" },
  { task: "remove", version: "collateral", step: 5, error: "Missing button: Remove Signal Paths" },
  { task: "remove", version: "volatile", step: 6, error: "Missing button: All 11" },
  { task: "remove", version: "missing", step: 2, error: "Missing button: Remove source" },
  {
    task: "filter",
    version: "leaky-filter",
    step: 1,
    error: "Unexpected button: Remove Quiet Systems",
  },
  { task: "preview", version: "wrong-count", step: 2, error: "Missing text: Atlas · 4 lessons" },
] as const;
