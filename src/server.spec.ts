// @vitest-environment node
/**
 * `chatlyUserHash`, and the two things that can be wrong with it.
 *
 * ── 1. The digest ──────────────────────────────────────────────────────
 *
 * A hash that is subtly different from the server's — base64 instead of hex,
 * uppercase, the email instead of the id, the secret hex-decoded first, a
 * separator between fields — fails CLOSED: the API answers 403 and the
 * message says only that verification failed. It never says "your hash is
 * base64". So this file does not test the function against its own docs. It
 * tests it against:
 *
 *   - the API's actual construction, lifted from `verifyIdentityHash` in
 *     `apps/api/src/modules/widget/security.ts`, including the constant-time
 *     comparison the API performs on it;
 *   - the literal digest `packages/sdk-node/src/index.spec.ts` pins for the
 *     same inputs, so the three implementations are nailed to one value
 *     rather than to each other.
 *
 * ── 2. Where it runs ──────────────────────────────────────────────────
 *
 * The identity-verification secret is a server secret. A helper that computes
 * this hash in a browser hands every visitor the ability to impersonate every
 * user — while the dashboard still reports identity verification as ON, which
 * is worse than having it off. The refusal is tested by faking the globals
 * that say "a visitor can read this".
 *
 * The environment is `node` for the same reason the SSR spec's is: in jsdom
 * `window` exists, so the guard would reject every call and the useful half
 * of this file could not run at all.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

import { afterEach, describe, expect, it } from 'vitest';

import {
  chatlyUserHash as browserStub,
  createIdentityHandler as browserHandler,
} from './server-browser.js';
import { chatlyUserHash, createIdentityHandler } from './server.js';

/**
 * `verifyIdentityHash` from `apps/api/src/modules/widget/security.ts`,
 * copied verbatim rather than imported.
 *
 * This package cannot depend on the API — it ships to a customer's bundler —
 * and the point of the copy is that it is the VERIFIER's logic, not the
 * minter's. If the two ever disagree, identity verification rejects every
 * legitimate visitor and the failure looks like a widget bug.
 */
function serverWouldVerify(secret: string, externalId: string, providedHash: string): boolean {
  if (secret.length === 0 || externalId.length === 0 || providedHash.length === 0) {
    return false;
  }
  const expected = createHmac('sha256', secret).update(externalId).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(providedHash.replace(/^sha256[:=]/, ''), 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
  delete (globalThis as { document?: unknown }).document;
});

describe('the digest the server verifies', () => {
  it('passes the API own verification', () => {
    const secret = 'sek_test_secret';
    const externalId = 'user_42';
    expect(serverWouldVerify(secret, externalId, chatlyUserHash(secret, externalId))).toBe(true);
  });

  it('matches the vector @chatlychat/sdk-node pins against the API', () => {
    // Three implementations, one literal. Pinning them against each other
    // would let all three drift together.
    expect(chatlyUserHash('sek_test_secret', 'user_42')).toBe(
      '5e26772dce97d5ba995796e621f83f2e97e6f8c3f9386dbf153a98ab24c10271',
    );
  });

  it('is 64 lowercase hex characters, not base64', () => {
    // `digest('base64')` is a one-character edit away and produces a
    // perfectly plausible-looking string that 403s every request.
    expect(chatlyUserHash('shh', 'user-1')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('uses the secret as the raw string it was copied as', () => {
    // The generated secret is 64 hex characters, so hex-DECODING it first is
    // the natural mistake. The API does not.
    const secret = 'a'.repeat(64);
    expect(chatlyUserHash(secret, 'user-1')).toBe(
      createHmac('sha256', secret).update('user-1').digest('hex'),
    );
    expect(chatlyUserHash(secret, 'user-1')).not.toBe(
      createHmac('sha256', Buffer.from(secret, 'hex')).update('user-1').digest('hex'),
    );
  });

  it('hashes the externalId alone — no email, no separator, no padding', () => {
    expect(chatlyUserHash('shh', 'user-1')).not.toBe(chatlyUserHash('shh', 'user-1:'));
    expect(chatlyUserHash('shh', 'user-1')).not.toBe(chatlyUserHash('shh', 'a@b.test'));
  });

  it('differs per user and per secret, which is the entire point', () => {
    expect(chatlyUserHash('shh', 'user-1')).not.toBe(chatlyUserHash('shh', 'user-2'));
    expect(chatlyUserHash('a', 'user-1')).not.toBe(chatlyUserHash('b', 'user-1'));
  });

  it.each([
    ['an empty secret', '', 'user-1'],
    ['an empty externalId', 'shh', ''],
  ])('refuses %s rather than returning a hash of nothing', (_label, secret, externalId) => {
    // An empty secret produces a valid-looking digest any attacker can also
    // compute, and the usual cause is an unset env var.
    expect(() => chatlyUserHash(secret, externalId)).toThrow();
  });
});

describe('refusing to run where a visitor could read the secret', () => {
  it('throws when a window exists', () => {
    (globalThis as { window?: unknown }).window = {};
    expect(() => chatlyUserHash('shh', 'user-1')).toThrow(/refusing to run in a browser/);
  });

  it('throws when only a document exists', () => {
    // `window` alone is shimmed by a few bundlers and by jsdom; either global
    // is enough of a signal to stop.
    (globalThis as { document?: unknown }).document = {};
    expect(() => chatlyUserHash('shh', 'user-1')).toThrow(/refusing to run in a browser/);
  });

  it('names the threat, not just the rule', () => {
    (globalThis as { window?: unknown }).window = {};
    expect(() => chatlyUserHash('shh', 'user-1')).toThrow(/impersonate/);
  });

  it('refuses BEFORE validating its arguments', () => {
    // Otherwise the browser message is shadowed by "secret is empty" in the
    // one case a developer is most likely to hit: a server-only env var read
    // in a client component, which is `undefined` there.
    (globalThis as { window?: unknown }).window = {};
    expect(() => chatlyUserHash('', '')).toThrow(/refusing to run in a browser/);
  });
});

describe('the browser stub the exports map points at', () => {
  it('exists with the same signature, so a bundle fails at the call and not at resolution', () => {
    expect(typeof browserStub).toBe('function');
    expect(browserStub.length).toBe(2);
  });

  it('throws when called, naming the threat and the fix', () => {
    expect(() => browserStub('shh', 'user-1')).toThrow(/bundled for the browser/);
    expect(() => browserStub('shh', 'user-1')).toThrow(/impersonate/);
    expect(() => browserStub('shh', 'user-1')).toThrow(/userHash/);
  });

  it('does not throw on IMPORT, which would take the whole chunk down', () => {
    // It is also imported in a real Node context by
    // `scripts/check-esm-linkable.mjs`, where an import-time throw would fail
    // the build for a reason that has nothing to do with the bug.
    expect(browserStub).toBeDefined();
  });
});

/**
 * The identity ROUTE (XP-4, EmojiDex 2026-11-16).
 *
 * Every assertion here was control-tested by breaking the thing it names and
 * watching this file fail: `no-store` deleted, `{ identity: null }` returned
 * for a signed-in visitor, the hash computed over the email instead of the
 * id, and the empty-secret guard moved inside the returned handler.
 */
describe('createIdentityHandler', () => {
  const SECRET = 'idv-secret-value';
  const req = (): Request => new Request('https://shop.example/api/chatly/identity');

  it('answers the envelope `identityEndpoint` parses, with the server’s own hash', async () => {
    const handler = createIdentityHandler({
      secret: SECRET,
      session: () => ({ externalId: 'user-1', email: 'ada@acme.test', name: 'Ada' }),
    });
    const res = await handler(req());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { identity: Record<string, unknown> | null };
    expect(body.identity).toEqual({
      externalId: 'user-1',
      email: 'ada@acme.test',
      name: 'Ada',
      // The VERIFIER's construction, through the same helper this file already
      // pins against the API and against `@chatlychat/sdk-node`.
      userHash: chatlyUserHash(SECRET, 'user-1'),
    });
    // The hash is over the id and nothing else — not the email, which is a
    // convenience field the API verifies nothing about.
    expect(body.identity?.['userHash']).not.toBe(chatlyUserHash(SECRET, 'ada@acme.test'));
  });

  it('sets no-store, which is the line this helper exists for', async () => {
    const handler = createIdentityHandler({ secret: SECRET, session: () => null });
    const res = await handler(req());
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
  });

  it('answers `identity: null` for a signed-out visitor, and only then', async () => {
    // `null` is the one value that signs the widget out (`identity-loop.ts`),
    // so it must be reachable — and must not be what an error looks like.
    const out = await createIdentityHandler({ secret: SECRET, session: () => null })(req());
    expect(await out.json()).toEqual({ identity: null });
  });

  it('lets an error from `session` propagate rather than signing everyone out', async () => {
    /*
     * The asymmetry from `identity-loop.ts`: a route that is briefly down
     * must not reset every signed-in visitor's session. Swallowing this into
     * `{ identity: null }` would do exactly that, site-wide, on one bad
     * deploy of the consumer's auth.
     */
    const handler = createIdentityHandler({
      secret: SECRET,
      session: () => Promise.reject(new Error('session store down')),
    });
    await expect(handler(req())).rejects.toThrow(/session store down/);
  });

  it('reads the request, so a cookie or header can be inspected', async () => {
    const seen: string[] = [];
    const handler = createIdentityHandler({
      secret: SECRET,
      session: (request) => {
        seen.push(request.headers.get('cookie') ?? '');
        return null;
      },
    });
    await handler(
      new Request('https://shop.example/api/chatly/identity', { headers: { cookie: 'sid=abc' } }),
    );
    expect(seen).toEqual(['sid=abc']);
  });

  it('refuses an empty secret at CREATION, not on the first signed-in visitor', () => {
    // A signed-OUT visitor never reaches the hash, so a guard inside the
    // handler would let a smoke test that does not sign in report a healthy
    // route and 500 in production later.
    expect(() => createIdentityHandler({ secret: '', session: () => null })).toThrow(
      /secret is empty/,
    );
  });

  /*
   * SlideCold, 2026-11-29. The creation-time throw above is right at runtime
   * and wrong at BUILD time: a Next.js route module is evaluated during
   * `next build` page-data collection, where runtime secrets are not set, so
   * `secret: process.env.X!` failed the build of every app that used this
   * helper as documented. The thunk form is the fix.
   */
  describe('a thunk secret, for frameworks that evaluate route modules at build time', () => {
    it('is NOT called at creation — the whole point, since `next build` has no secret', () => {
      let calls = 0;
      const handler = createIdentityHandler({
        secret: () => {
          calls += 1;
          return SECRET;
        },
        session: () => null,
      });
      expect(calls).toBe(0);
      expect(typeof handler).toBe('function');
    });

    it('produces the same hash as the string form, so neither is a different contract', async () => {
      const res = await createIdentityHandler({
        secret: () => SECRET,
        session: () => ({ externalId: 'user-1' }),
      })(req());
      const body = (await res.json()) as { identity: { userHash: string } | null };
      expect(body.identity?.userHash).toBe(chatlyUserHash(SECRET, 'user-1'));
    });

    it('accepts an async thunk, because reading a secret can be a fetch', async () => {
      const res = await createIdentityHandler({
        secret: () => Promise.resolve(SECRET),
        session: () => ({ externalId: 'user-1' }),
      })(req());
      const body = (await res.json()) as { identity: { userHash: string } | null };
      expect(body.identity?.userHash).toBe(chatlyUserHash(SECRET, 'user-1'));
    });

    it('is re-read per request, so an overlapping secret rotation needs no redeploy', async () => {
      let current = 'first-secret';
      const handler = createIdentityHandler({
        secret: () => current,
        session: () => ({ externalId: 'user-1' }),
      });
      const one = (await (await handler(req())).json()) as { identity: { userHash: string } };
      current = 'second-secret';
      const two = (await (await handler(req())).json()) as { identity: { userHash: string } };
      expect(one.identity.userHash).toBe(chatlyUserHash('first-secret', 'user-1'));
      expect(two.identity.userHash).toBe(chatlyUserHash('second-secret', 'user-1'));
      expect(one.identity.userHash).not.toBe(two.identity.userHash);
    });

    it('refuses an empty resolved secret for a SIGNED-OUT visitor too', async () => {
      /*
       * The ordering that matters. `session` is consulted AFTER the secret is
       * resolved, so a handler with no usable secret fails for everyone. Check
       * it after, and a signed-out visitor answers `{ identity: null }` from a
       * broken route — which passes every smoke test that does not sign in,
       * and is exactly the failure the string form's creation-time throw
       * exists to prevent.
       */
      const handler = createIdentityHandler({ secret: () => '', session: () => null });
      await expect(handler(req())).rejects.toThrow(/returned an empty string/);
    });

    it('does not consult `session` at all when the secret is unusable', async () => {
      let asked = false;
      const handler = createIdentityHandler({
        secret: () => '',
        session: () => {
          asked = true;
          return null;
        },
      });
      await expect(handler(req())).rejects.toThrow(/empty string/);
      expect(asked).toBe(false);
    });
  });

  /*
   * SlideCold, 2026-11-29. The channel supports IDV v2 `identityToken` with
   * signed attributes, and this helper only ever answered v1 — so signing a
   * plan meant hand-rolling an HS256 JWT against a claim contract that is
   * not published anywhere a customer reads.
   *
   * The claim shape asserted here is `identityTokenClaimsSchema`'s, from
   * `apps/api/src/modules/widget/widget-identity-token.ts`. It is pinned by
   * hand because this package cannot import the API; if that schema changes,
   * THIS is the file that has to change with it.
   */
  describe('IDV v2: minting an identityToken', () => {
    const decode = (
      token: string,
    ): { header: Record<string, unknown>; claims: Record<string, unknown> } => {
      const [h, c] = token.split('.');
      return {
        header: JSON.parse(Buffer.from(h ?? '', 'base64url').toString('utf8')) as Record<
          string,
          unknown
        >,
        claims: JSON.parse(Buffer.from(c ?? '', 'base64url').toString('utf8')) as Record<
          string,
          unknown
        >,
      };
    };
    const tokenFrom = async (res: Response): Promise<string> => {
      const body = (await res.json()) as { identity: { identityToken?: string } | null };
      const token = body.identity?.identityToken;
      expect(typeof token).toBe('string');
      return token as string;
    };

    it('answers externalId + identityToken, and NOT an unsigned copy of the fields', async () => {
      const res = await createIdentityHandler({
        secret: SECRET,
        publicId: 'acme-web',
        session: () => ({ externalId: 'user-1', email: 'ada@acme.test', name: 'Ada' }),
      })(req());
      const body = (await res.json()) as { identity: Record<string, unknown> };
      expect(Object.keys(body.identity).sort()).toEqual(['externalId', 'identityToken']);
      // The signed fields live in the token; an unsigned twin beside them
      // would invite a reader to trust whichever they found first.
      expect(body.identity['userHash']).toBeUndefined();
      expect(body.identity['email']).toBeUndefined();
    });

    it('signs HS256 over the claims the server requires, with the audience it checks', async () => {
      const token = await tokenFrom(
        await createIdentityHandler({
          secret: SECRET,
          publicId: 'acme-web',
          session: () => ({ externalId: 'user-1' }),
        })(req()),
      );
      const { header, claims } = decode(token);
      expect(header).toEqual({ alg: 'HS256', typ: 'JWT' });
      expect(claims['sub']).toBe('user-1');
      // `identityTokenAudience(publicId)` on the server. Without this check a
      // token minted for one channel replays at another sharing the secret.
      expect(claims['aud']).toBe('chatly:acme-web');
      // BOTH required: the server refuses a token missing either, because an
      // identity assertion with no expiry cannot have its lifetime bounded.
      expect(typeof claims['iat']).toBe('number');
      expect(typeof claims['exp']).toBe('number');
      expect((claims['exp'] as number) - (claims['iat'] as number)).toBe(120);
    });

    it('produces a signature that verifies against the secret, and only that secret', async () => {
      const token = await tokenFrom(
        await createIdentityHandler({
          secret: SECRET,
          publicId: 'acme-web',
          session: () => ({ externalId: 'user-1' }),
        })(req()),
      );
      const [h, c, sig] = token.split('.');
      const expected = createHmac('sha256', SECRET).update(`${h}.${c}`).digest('base64url');
      expect(sig).toBe(expected);
      expect(sig).not.toBe(createHmac('sha256', 'other').update(`${h}.${c}`).digest('base64url'));
    });

    it('signs attrs, which is the whole reason the option exists', async () => {
      const token = await tokenFrom(
        await createIdentityHandler({
          secret: SECRET,
          publicId: 'acme-web',
          attrs: () => Promise.resolve({ plan: 'pro', igAccounts: 3 }),
          session: () => ({ externalId: 'user-1' }),
        })(req()),
      );
      expect(decode(token).claims['attrs']).toEqual({ plan: 'pro', igAccounts: 3 });
    });

    it('hands `attrs` the request, so a plan can be read from a cookie', async () => {
      const seen: string[] = [];
      await createIdentityHandler({
        secret: SECRET,
        publicId: 'acme-web',
        attrs: (request) => {
          seen.push(request.headers.get('cookie') ?? '');
          return {};
        },
        session: () => ({ externalId: 'user-1' }),
      })(new Request('https://shop.example/i', { headers: { cookie: 'sid=abc' } }));
      expect(seen).toEqual(['sid=abc']);
    });

    it('signs phone in v2 and IGNORES it in v1, rather than dropping it silently', async () => {
      const subject = { externalId: 'user-1', phone: '+15551234567' } as const;
      const v2 = await tokenFrom(
        await createIdentityHandler({
          secret: SECRET,
          publicId: 'acme-web',
          session: () => subject,
        })(req()),
      );
      expect(decode(v2).claims['phone']).toBe('+15551234567');
      // v1 has no envelope field for it, so it must not appear as though it had.
      const v1 = (await (
        await createIdentityHandler({ secret: SECRET, session: () => subject })(req())
      ).json()) as { identity: Record<string, unknown> };
      expect(v1.identity['phone']).toBeUndefined();
      expect(v1.identity['userHash']).toBe(chatlyUserHash(SECRET, 'user-1'));
    });

    it('refuses `attrs` without `publicId` at creation, not by dropping them', () => {
      expect(() =>
        createIdentityHandler({
          secret: SECRET,
          attrs: () => ({ plan: 'pro' }),
          session: () => null,
        }),
      ).toThrow(/`attrs` needs `publicId`/);
    });

    it('refuses a lifetime over the server ceiling, rather than minting refused tokens', () => {
      expect(() =>
        createIdentityHandler({
          secret: SECRET,
          publicId: 'acme-web',
          tokenLifetimeSeconds: 301,
          session: () => null,
        }),
      ).toThrow(/exceeds the 300s maximum/);
      expect(() =>
        createIdentityHandler({
          secret: SECRET,
          publicId: 'acme-web',
          tokenLifetimeSeconds: 300,
          session: () => null,
        }),
      ).not.toThrow();
    });

    it('refuses an oversized token and names attrs, which the API cannot', async () => {
      /*
       * Over `MAX_TOKEN_BYTES` the API answers null from `readIdentityToken`,
       * which is indistinguishable from a forged signature — the integrator
       * sees "verification failed" and nothing about size.
       */
      const handler = createIdentityHandler({
        secret: SECRET,
        publicId: 'acme-web',
        attrs: () => ({ blob: 'x'.repeat(5000) }),
        session: () => ({ externalId: 'user-1' }),
      });
      await expect(handler(req())).rejects.toThrow(/over the 4096-byte limit/);
      await expect(handler(req())).rejects.toThrow(/attrs/);
    });

    it('still answers v1 when `publicId` is absent, so nothing existing moved', async () => {
      const body = (await (
        await createIdentityHandler({ secret: SECRET, session: () => ({ externalId: 'user-1' }) })(
          req(),
        )
      ).json()) as { identity: Record<string, unknown> };
      expect(body.identity['userHash']).toBe(chatlyUserHash(SECRET, 'user-1'));
      expect(body.identity['identityToken']).toBeUndefined();
    });

    it('sets no-store on a v2 answer too \u2014 a token is more cacheable-looking, not less', async () => {
      const res = await createIdentityHandler({
        secret: SECRET,
        publicId: 'acme-web',
        session: () => ({ externalId: 'user-1' }),
      })(req());
      expect(res.headers.get('cache-control')).toBe('no-store');
    });
  });

  it('has a browser stub that throws at creation, naming the threat', () => {
    expect(typeof browserHandler).toBe('function');
    expect(() => browserHandler({ secret: 'shh', session: () => null })).toThrow(
      /bundled for the browser/,
    );
    expect(() => browserHandler({ secret: 'shh', session: () => null })).toThrow(/impersonate/);
  });
});
