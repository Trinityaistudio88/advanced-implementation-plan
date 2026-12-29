/** Runs a code step inside QuickJS compiled to WebAssembly. The code sees its input text and
 * nothing else: no files, network, environment, timers or host objects. Memory, stack and time
 * are capped, so the worst it can do is fail its own step. */
import { getQuickJS, shouldInterruptAfterDeadline } from "quickjs-emscripten";

export const CODE_LIMITS = { memory: 16 * 1024 * 1024, stack: 256 * 1024, ms: 500, output: 4000 };

export async function runCode(
  code: string,
  input: string,
): Promise<{ ok: true; output: string } | { ok: false; error: string }> {
  const quickjs = await getQuickJS();
  const runtime = quickjs.newRuntime();
  try {
    runtime.setMemoryLimit(CODE_LIMITS.memory);
    runtime.setMaxStackSize(CODE_LIMITS.stack);
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + CODE_LIMITS.ms));
    const context = runtime.newContext();
    try {
      // The input travels as a string literal, so it is data and can never become code.
      const result = context.evalCode(
        `"use strict";const __r=(function(input){${code}\n})(${JSON.stringify(input)});` +
          `typeof __r==="string"?__r:JSON.stringify(__r===undefined?null:__r)`,
      );
      if (result.error) {
        result.error.dispose();
        return { ok: false, error: "code_failed" };
      }
      const output = context.getString(result.value);
      result.value.dispose();
      return { ok: true, output: output.slice(0, CODE_LIMITS.output) };
    } finally {
      context.dispose();
    }
  } catch {
    // Running out of memory can surface as a thrown host error.
    return { ok: false, error: "code_limit_exceeded" };
  } finally {
    try {
      runtime.dispose();
    } catch {
      // A runtime that hit its memory limit can refuse to free cleanly.
    }
  }
}
