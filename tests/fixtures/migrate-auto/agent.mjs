// SPDX-License-Identifier: Apache-2.0
// Stands in for the command line of an agent. The test that loads the same module says what it does with a task.
export const agent = { run: () => ({ text: '' }) };
export default task => agent.run(task);
