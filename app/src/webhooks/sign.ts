// Signing for outbound webhooks (docs/specs/webhooks.md, "Signing").
// The signatures are given; the bodies are yours to write.

export interface VerifyOptions {
  // The current time in unix seconds. Default: the clock.
  now?: number;
  // How far `t` may be from `now`, either way. Default 300.
  toleranceSec?: number;
}

// The X-Shoal-Signature header value for `body` sent at `timestamp`.
export function sign(secret: string, body: string, timestamp: number): string {
  void secret;
  void body;
  void timestamp;
  throw new Error('not built yet: see docs/specs/webhooks.md');
}

// True when `header` is a valid, fresh signature of `body` with `secret`.
export function verifySignature(
  secret: string,
  header: string,
  body: string,
  options: VerifyOptions = {},
): boolean {
  void secret;
  void header;
  void body;
  void options;
  throw new Error('not built yet: see docs/specs/webhooks.md');
}
