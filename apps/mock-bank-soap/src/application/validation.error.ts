/**
 * The simulator's own validation error. Kept local so the mock bank does not
 * depend on the gateway's domain errors; the control API maps it to a 400.
 */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}
