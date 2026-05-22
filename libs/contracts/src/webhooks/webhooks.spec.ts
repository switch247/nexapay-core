import {
  computeWebhookSignature,
  formatWebhookSignature,
  verifyWebhookSignature,
} from './webhooks';

const SECRET = 'merchant-signing-secret';
const BODY = '{"eventId":"event-1"}';
const TIMESTAMP = 1_779_444_000;

function header(timestamp = TIMESTAMP, signature?: string): string {
  return formatWebhookSignature(
    timestamp,
    signature ?? computeWebhookSignature(SECRET, timestamp, BODY),
  );
}

describe('webhook signatures', () => {
  it('accepts a signature produced by the documented algorithm', () => {
    expect(
      verifyWebhookSignature({
        secret: SECRET,
        header: header(),
        body: BODY,
        nowSeconds: TIMESTAMP,
      }),
    ).toBe(true);
  });

  it('rejects a tampered body', () => {
    expect(
      verifyWebhookSignature({
        secret: SECRET,
        header: header(),
        body: `${BODY} `,
        nowSeconds: TIMESTAMP,
      }),
    ).toBe(false);
  });

  it('rejects a timestamp outside the tolerance window', () => {
    expect(
      verifyWebhookSignature({
        secret: SECRET,
        header: header(),
        body: BODY,
        nowSeconds: TIMESTAMP + 301,
      }),
    ).toBe(false);
  });

  it('rejects a malformed header', () => {
    for (const value of [
      undefined,
      '',
      'v1=abc',
      `t=${TIMESTAMP}`,
      `t=not-a-number,v1=${'0'.repeat(64)}`,
      `t=${TIMESTAMP},v1=short`,
    ]) {
      expect(
        verifyWebhookSignature({
          secret: SECRET,
          header: value,
          body: BODY,
          nowSeconds: TIMESTAMP,
        }),
      ).toBe(false);
    }
  });

  it('rejects a signature made with a different secret', () => {
    const forged = formatWebhookSignature(
      TIMESTAMP,
      computeWebhookSignature('other-secret', TIMESTAMP, BODY),
    );

    expect(
      verifyWebhookSignature({
        secret: SECRET,
        header: forged,
        body: BODY,
        nowSeconds: TIMESTAMP,
      }),
    ).toBe(false);
  });
});
