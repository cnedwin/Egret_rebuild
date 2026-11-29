// SPDX-License-Identifier: Apache-2.0

/**
 * Observes an asynchronous value a callback or port returned where none is accepted, so that its rejection is
 * handled, without awaiting it or accepting it. The caller still refuses the value with its own error.
 */
export function observeRejectedResult(result: unknown): void {
  const ignoreRejection = (): void => {};
  try {
    // Intrinsic brand checking recognizes native Promises from other realms and
    // avoids consulting an overridden .then property on a native Promise.
    void Reflect.apply(Promise.prototype.then, result, [undefined, ignoreRejection]);
  } catch {
    // Ordinary thenables (including throwing then getters) are assimilated into
    // a handled Promise. Observation must not replace the caller's cause.
    try {
      void Promise.resolve(result).then(undefined, ignoreRejection);
    } catch {
      /* A hostile constructor cannot make the value acceptable. */
    }
  }
}
