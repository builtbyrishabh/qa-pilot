import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";

const label = z.string().trim().min(1).max(256);
const checks = z
  .strictObject({
    buttons: z.array(label).min(1).optional(),
    absent: z.array(label).min(1).optional(),
    see: z.array(label).min(1).optional(),
    gone: z.array(label).min(1).optional(),
    value: z.strictObject({ name: label, text: z.string() }).optional(),
    buttonCount: z
      .strictObject({ prefix: z.string().min(1), total: z.number().int().nonnegative() })
      .optional(),
  })
  .refine(
    (c) => c.buttons || c.see || c.value || c.buttonCount?.total,
    "Include a positive readiness check",
  );
export const spec = z.strictObject({
  name: z.string().regex(/^[a-z][a-z0-9-]{0,40}$/),
  goal: z.string().min(1).max(1500),
  ready: checks,
  steps: z
    .array(z.strictObject({ do: label, op: z.enum(["click", "fill", "reload"]), expect: checks }))
    .min(1)
    .max(40),
});
export const action = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("click"), name: label }),
  z.strictObject({ op: z.literal("fill"), name: label, value: z.string().max(1024) }),
  z.strictObject({ op: z.literal("reload") }),
]);
export const recipe = z.strictObject({ specHash: z.string(), actions: z.array(action) });
export type Action = z.infer<typeof action>;
export type Spec = z.infer<typeof spec>;
export type Recipe = z.infer<typeof recipe>;
export type Checks = z.infer<typeof checks>;
export function fingerprint(task: Spec) {
  return createHash("sha256").update(JSON.stringify(task)).digest("hex");
}
export function loadTask(path: string) {
  return spec.parse(JSON.parse(readFileSync(path, "utf8")));
}
export function validate(task: Spec, plan: Recipe) {
  if (
    plan.specHash !== fingerprint(task) ||
    plan.actions.length !== task.steps.length ||
    plan.actions.some((a, i) => a.op !== task.steps[i].op)
  )
    throw Error("Recipe does not match the current contract. Review and relearn.");
}
export function localOrigin(address: string) {
  const url = new URL(address);
  if (
    url.protocol !== "http:" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password
  )
    throw Error("Use a disposable loopback HTTP test app");
  return url.origin;
}
