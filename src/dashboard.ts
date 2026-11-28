/**
 * How `testingbot()` and `testingbotBrowsers()` name their sessions on the
 * TestingBot dashboard, so a run's device and browser sessions read alike:
 * every session of a run sits in the build named after the run id.
 */

/** A worker slot's session name when none is set: `e2e-<run id>-<target>-<slot>`, slots counting from 1. */
export function defaultSessionName({ runId, targetName, slot }: { runId: string; targetName: string; slot: number }): string {
  return `e2e-${runId}-${targetName}-${slot + 1}`;
}

/**
 * The dashboard name of a slot's session: the configured name, with `-<slot>`
 * appended when the target uses more than one slot, so each slot's session
 * has its own name in the build.
 */
export function slotSessionName(
  sessionName: string | undefined,
  request: { runId: string; targetName: string; slot: number; slots: number },
): string {
  if (sessionName === undefined) return defaultSessionName(request);
  return request.slots > 1 ? `${sessionName}-${request.slot + 1}` : sessionName;
}
