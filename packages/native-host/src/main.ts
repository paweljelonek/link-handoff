import { PRODUCT_NAME } from '@link-handoff/core';

/** Process entry point. The native messaging loop is added in a later milestone. */
export function main(): number {
  process.stderr.write(`${PRODUCT_NAME} native host\n`);
  return 0;
}
