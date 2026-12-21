import { newAsyncContext } from "quickjs-emscripten";

// Generated programs get one JSON bridge into a fresh WASM interpreter. No host objects cross it.
export async function execute(
  source: string,
  api: string,
  dispatch: (request: unknown) => Promise<unknown>,
  maxCalls = 60,
): Promise<unknown> {
  if (source.length > 12_000) throw Error("Program too long");
  const ctx = await newAsyncContext();
  const deadline = performance.now() + 20_000;
  let interrupts = 0,
    calls = 0;
  let failure: Error | undefined;
  try {
    ctx.runtime.setMemoryLimit(16 * 1024 * 1024);
    ctx.runtime.setMaxStackSize(384 * 1024);
    ctx.runtime.setInterruptHandler(() => ++interrupts > 500 || performance.now() > deadline);
    const call = ctx.newAsyncifiedFunction("__tool", async (handle) => {
      if (failure) throw failure;
      try {
        if (++calls > maxCalls || performance.now() > deadline)
          throw Error("Program exceeded tool budget");
        if (!handle || ctx.typeof(handle) !== "string") throw Error("Expected a JSON string");
        const s = ctx.getString(handle);
        if (s.length > 8192) throw Error("Tool arguments too large");
        const result = await dispatch(JSON.parse(s));
        return ctx.newString(JSON.stringify(result ?? null));
      } catch (e) {
        // Even if the guest catches this exception, the host still rejects the run.
        failure = e instanceof Error ? e : Error("Tool failed");
        throw failure;
      }
    });
    call.consume((fn) => ctx.setProp(ctx.global, "__tool", fn));
    const result = await ctx.evalCodeAsync(`"use strict";
      const call = request => JSON.parse(__tool(JSON.stringify(request)));
      ${api}
      JSON.stringify((function(){
        ${source}
      })() ?? null)`);
    if (result.error && failure) {
      result.error.dispose();
      throw failure;
    }
    const output = ctx.unwrapResult(result).consume((handle) => ctx.getString(handle));
    if (failure) throw failure;
    if (output.length > 32_768) throw Error("Return a smaller result");
    return JSON.parse(output);
  } finally {
    ctx.dispose();
  }
}
