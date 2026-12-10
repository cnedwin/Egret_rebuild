import { describeErrorCode } from './errorHelp.js';

const byteReasons = [
  'color',
  'upload',
  'readback',
  'canonical',
  'pending-upload',
  'pending-readback',
  'pending-pages',
  'pending-geometry',
  'pending-color',
  'pending-canonical'
] as const;

/** Backing pixels and maximum effect nesting. Pending requests include work already held. */
type BudgetDetails = {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly hint: string;
} & (
  | { readonly reason: (typeof byteReasons)[number]; readonly requestedBytes: number; readonly limitBytes: number }
  | { readonly reason: 'pending-frames'; readonly requestedFrames: number; readonly limitFrames: number }
);

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

// Only explicit own data fields qualify. Never enumerate an input, invoke an accessor or mine a cause for details.
function snapshotDetails(options: EgretErrorOptions): BudgetDetails | undefined {
  try {
    const source: unknown = Object.getOwnPropertyDescriptor(options, 'details')?.value;
    if (!source || typeof source !== 'object') return;
    const read = (key: string): unknown => Object.getOwnPropertyDescriptor(source, key)?.value;
    const width = read('width'),
      height = read('height'),
      depth = read('depth'),
      hint = read('hint'),
      reason = read('reason');
    if (!count(width) || !width || !count(height) || !height || !count(depth)) return;
    if (typeof hint !== 'string' || hint.length > 512 || !hint.trim() || /[\x00-\x1f\x7f]/.test(hint)) return;
    if (reason === 'pending-frames') {
      const requestedFrames = read('requestedFrames'),
        limitFrames = read('limitFrames');
      if (count(requestedFrames) && count(limitFrames))
        return Object.freeze({ reason, width, height, depth, hint, requestedFrames, limitFrames });
      return;
    }
    const key = byteReasons.find(item => item === reason);
    if (!key) return;
    const requestedBytes = read('requestedBytes'),
      limitBytes = read('limitBytes');
    if (count(requestedBytes) && count(limitBytes))
      return Object.freeze({ reason: key, width, height, depth, hint, requestedBytes, limitBytes });
  } catch {
    // A hostile descriptor trap must not replace the original error.
    return;
  }
}

/** Optional diagnostics are independent of the primary and cleanup failures. */
export interface EgretErrorOptions {
  readonly cause?: unknown;
  readonly details?: BudgetDetails | undefined;
  readonly cleanupErrors?: readonly unknown[];
}

/** The cause in a few words: an SDK error's own message, which carries its cause in turn, or another error's name and message. */
function causeText(cause: unknown, code?: string): string {
  if (!(cause instanceof Error)) return '';
  // The same code wrapped again adds nothing: what lies under it is told instead.
  if (code !== undefined && cause instanceof EgretError && cause.code === code) return causeText(cause.cause, code);
  let text: string;
  try {
    const { name, message } = cause;
    if (typeof message !== 'string' || message === '') return '';
    text = cause instanceof EgretError || typeof name !== 'string' || name === '' ? message : name + ': ' + message;
  } catch {
    return '';
  }
  return ' Cause: ' + (text.length > 480 ? text.slice(0, 480) + '…' : text);
}

/** Stable machine-readable code, original cause, and associated cleanup failures. The message is for people and may change. */
export class EgretError extends Error {
  public readonly code: string;
  /** A frozen budget snapshot when the failing check supplied one. */
  declare public readonly details?: BudgetDetails;
  public readonly cleanupErrors: readonly unknown[];

  public constructor(code: string, options: EgretErrorOptions = {}) {
    // The message is the code and, where this SDK has one, a sentence about it. Programs read `code`.
    // What caused it follows, so a log line that shows only the message still names the first failure.
    const help = describeErrorCode(code);
    super((help === '' ? code : code + ': ' + help) + causeText(options.cause, code), { cause: options.cause });
    this.name = 'EgretError';
    this.code = code;
    const details = snapshotDetails(options);
    if (details) Object.defineProperty(this, 'details', { value: details, enumerable: true });
    // Copy and freeze the list without replacing the original failure cause.
    this.cleanupErrors = Object.freeze([...(options.cleanupErrors ?? [])]);
  }
}
