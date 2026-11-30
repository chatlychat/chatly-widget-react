# @chatlychat/widget-react — changelog

## 0.29.1 — 2026-11-30

- **The empty-secret error named a variable that does not exist.** It told an
  integrator to pass `secret: () => process.env.YOUR_SECRET ?? ''`, and the
  docblock beside it said `process.env.X`. Both are now
  `CHATLY_IDV_SECRET`, which is the name the published docs use. Only strings
  changed — no behaviour — but this is the message somebody reads at the
  moment identity verification is refusing to start, and a repo gate
  (`check-env-documented`) had already scraped the two placeholders out of
  this file as environment variables an operator cannot find.

## 0.29.0 — 2026-11-29

- **`createIdentityHandler` accepts `secret` as a function, so it no longer
  fails `next build`.** The creation-time check on an empty secret is right at
  runtime and wrong at build time: a Next.js route module is evaluated during
  `next build` page-data collection, where runtime secrets are not set, so the
  documented `secret: process.env.X!` form failed the BUILD of every app that
  used it. A thunk is not called at creation, and is resolved per request —
  which also means an overlapping secret rotation needs no redeploy, where a
  cached value would turn a rotation designed to overlap into an outage. The
  resolved secret is checked BEFORE `session` is consulted, so a bad
  environment fails for signed-out visitors too instead of passing every smoke
  test that does not sign in. The string form is unchanged. Reported by an
  integrator wiring a Next 14.2 app on 2026-11-29.

- **`createIdentityHandler` can mint an IDV v2 `identityToken`.** Pass
  `publicId` and it signs an HS256 token instead of computing a `userHash`;
  pass `attrs` and your own attributes — a plan, a seat count — are signed
  claims the API treats as asserted by your server. Previously this meant
  hand-rolling a JWT against a claim contract published nowhere a customer
  reads. `phone` is now a signable subject field (v2 only; it has no v1
  envelope field, so it is ignored rather than silently dropped into a hash
  answer). No new dependency: HS256 is one HMAC over the signing input.

  Four server rules are enforced at the helper rather than discovered as a
  403: `publicId` is required for v2 (the audience is `chatly:<publicId>`,
  which is what stops cross-channel replay); `attrs` without `publicId`
  throws at creation; `tokenLifetimeSeconds` defaults to 120 and is refused
  over 300; and a token over 4096 bytes is refused by name, because the API
  rejects an oversized one as plain "verification failed".

## 0.28.0 — 2026-11-25

- **Re-released so the caret range reaches `@chatlychat/widget-element@0.29.0`**
  and with it `visitor: { tokenUrl }` and `conversation.out_of_scope`. No
  source change here: the dependency is `workspace:*` in the monorepo and is
  rewritten to a caret at publish time, so 0.27.1's published manifest pins
  `^0.28.0` and a consumer of this package could not install the new element
  however much they wanted it. A sibling's minor needs the dependent
  re-released; that is the whole of this version.

## 0.27.1 — 2026-11-19

- **0.27.0's `exactOptionalPropertyTypes` fix only reached four props.**
  `<ChatlyWidget>` extended `ChatlyEmbedOptions` raw, so the four props it
  declares itself (`inline`, `className`, `style`, and the handlers) accepted
  a forwarded `undefined` and the **24 inherited embed options did not** —
  which is every option a host actually forwards: `identityEndpoint`,
  `locale`, `theme`, `behavior`, `copy` and the rest. Fixed with a
  `LooseOptions` type that widens the inherited options and leaves `publicId`
  required.

  `<ChatlyLauncher>` was already correct and is unchanged: it uses
  `Loose<Partial<…>>` deliberately, because an absent `publicId` is its
  owner/companion switch.

  **Why the gate agreed:** its fixture forwarded `className` and stopped
  there, so it exercised only the props named in the fix. It now forwards an
  inherited option on both components and pins `publicId` required on the
  widget and optional on the launcher, and control-fails against the exact
  shape 0.27.0 shipped.

## 0.27.0 — 2026-11-19

- **Optional props accept `undefined` under `exactOptionalPropertyTypes`**
  (snapnedit CHT-B6). `<ChatlyWidget className={maybeUndefined} />` and
  `<ChatlyLauncher onClick={maybeHandler} />` typecheck now; previously they
  needed `{...(x ? { x } : {})}`. See `@chatlychat/widget-element@0.28.0` for
  the reasoning — the handler types are inherited from there, and the embed
  options are widened here through a `Loose<T>` mapped type that preserves `?`
  while widening the value.

  Non-breaking: every previously valid assignment still typechecks.

## 0.26.0 — 2026-11-16

- **`createIdentityHandler({ secret, session })`** — the identity route, from
  `@chatlychat/widget-react/server` (EmojiDex XP-4). Every customer with
  signed-in users was writing the same ~40 lines: read your own session, shape
  `{ identity }`, compute the `userHash`, and remember
  `cache-control: no-store`. You now write the session lookup and nothing
  else.

  ```ts
  // app/api/chatly/identity/route.ts
  import { createIdentityHandler } from '@chatlychat/widget-react/server';

  export const GET = createIdentityHandler({
    secret: process.env.CHATLY_IDV_SECRET!,
    session: async (request) => {
      const user = await getUser(request);
      return user === null ? null : { externalId: user.id, email: user.email };
    },
  });
  ```

  Three details it owns, each one reported by somebody who had to find it:
  `cache-control: no-store`, because a cached identity answer served to the
  wrong visitor is the worst bug this feature has; returning
  `{ identity: null }` for a signed-out visitor, which is the only value that
  signs one out (an absent key does not); and hashing the `externalId` and
  never the email.

  It is server-only and says so loudly. The `/server` subpath keeps its
  `browser` condition, so a bundler that pulls this into a client component
  gets a module that **throws at creation** naming the threat, rather than
  your identity secret in a bundle. An empty `secret` is refused at creation
  too, since the alternative is a hash every visitor can forge.

## 0.25.1 — 2026-11-03

- Picks up `@chatlychat/widget-element` 0.27.1, where this release's only
  change lives: `visitor.getToken` may now be typed to answer `null`, so
  `<ChatlyLauncher visitor={{ getToken }} />` takes an Atlas-shaped
  `() => Promise<string | null>` with no cast. `ChatlyIdentity` is re-exported
  from this package, and the dependency range is a caret, so a fresh install of
  0.25.0 already resolves the new element; a tree with a lockfile does not.
  This release is for that tree, and has no source change of its own.

## 0.25.0 — 2026-11-03

- Picks up `@chatlychat/widget-element` 0.27.0, which is where the fix an
  integrator needs lives: `<ChatlyLauncher visitor={{ getToken }} />` now
  identifies a visitor on a channel verifying against an identity provider,
  and a re-created `getToken` arrow no longer re-identifies on every render.
  No source change in this package.

## 0.24.1 — 2026-10-30

- Published with no changelog entry of its own, which is why
  `check-sibling-peer-ranges` was red. Recorded here rather than invented: the
  commit that set the version carried no package source change.

## 0.24.0 — 2026-10-28

Picks up `@chatlychat/widget-element` 0.26.0: `controls.setCart`, the basket
half of the commerce surface.

Nothing in this package's own source changed, and that is why the version
moved anyway — it depends on `@chatlychat/widget-element` through
`workspace:*`, which publishes as an EXACT version, so a React consumer cannot
reach a new control until this package is republished against the element
version that has it. That dependency edge is invisible to
`check-unreleased-package-changes`, which reasons per package.

### Note on these two versions

0.23.0 and 0.24.0 were both in `package.json` with no entry here.

## 0.22.0 — 2026-10-26

Picks up `@chatlychat/widget-element` 0.24.0: `theme.colorScheme: 'host'` (the
widget follows your page's own light/dark switch, no `MutationObserver`
needed) and a typed `onError` — `ChatlyErrorEvent` is re-exported from this
package's root, and an `init` failure now carries `apiCode`, `operation` and
`retryable` alongside the existing `code`.

## 0.21.0 — 2026-10-26

Picks up `@chatlychat/widget-element` 0.23.0: a changed `theme` prop on `<ChatlyWidget>` and `<ChatlyLauncher>` is applied live with `setTheme` instead of re-initialising, so a theme computed from light/dark state no longer closes an open panel. Removing a top-level key still re-initialises, since a merge cannot un-apply one. See that package's changelog for the limit.

## 0.20.0 — 2026-10-26

Picks up `@chatlychat/widget-element` 0.22.0, and with it a privacy fix for `<ChatlyWidget>` and `<ChatlyLauncher>`: **`visitor={null}` now signs the visitor out on MOUNT**, not only when the prop changes. A page that renders already signed out used to leave the previous account's external id in the browser, because `reset()` needs an identity→nothing transition and a fresh page load never makes one.

`visitor={user ? {…} : null}` is the opt-in. `visitor={user ? {…} : undefined}` is unchanged and still does nothing, deliberately — an absent prop cannot be told apart from "my auth check has not resolved yet", and resetting there would drop a live conversation on every slow endpoint. See that package's changelog.

## 0.19.0 — 2026-10-26

Picks up `@chatlychat/widget-element` 0.21.0: a `useChatly()` call made before `<ChatlyWidget>` has mounted is **queued and replayed** instead of dropped, so a "Chat with us" link in a header above the component keeps its first click.

`useChatly()` also offers **`load()`** now — start the bundle download without opening anything, which `lazy="manual"` needs for a returning chatter and a hover-prefetch on your own button wants. It was the one thing the README still sent you to `window.Chatly` for. It is not a widget method (the loader owns `load`), so it is composed onto the hook rather than added to `controls`, which mirrors the widget's own API exactly.

## 0.18.0 — 2026-10-26

Picks up `@chatlychat/widget-element` 0.20.0, and with it a privacy fix that applies to `<ChatlyWidget>` and `<ChatlyLauncher>`: with `lazy` set to anything but `'off'`, nothing is requested from any Chatly host until the visitor reaches for the chat. Previously every mode fetched `loader.js` on page load. See that package's changelog for why it needed a code move rather than a branch.

## 0.17.0 — 2026-10-26

Picks up `@chatlychat/widget-element` 0.19.0. New prop `onNotice` for the bot's ephemeral notice: it receives `{ conversationId, replyTo, body }`.

## 0.16.0 — 2026-10-26

Picks up `@chatlychat/widget-element` 0.18.0. New prop `onNavigate` for the `navigate` card action: it receives `{ path, label, conversationId, messageId, actionId }` and is what stops the widget navigating by itself.

## 0.15.2 — 2026-10-26

Picks up `@chatlychat/widget-element` 0.17.0. **Behaviour change: visit telemetry is now opt-in.** The widget's own `visitor.*` events are held until analytics consent is granted, and opening the chat no longer grants it. New prop `analytics="grant"` for sites outside any consent regime.

## 0.15.1 — 2026-10-25

Pins `@chatlychat/widget-element` 0.16.2, which adds `setConsent` and CMP-neutral `consent: 'auto'`.

## 0.15.0 — 2026-10-25

- **`<ChatlyLauncher anchor="[data-bar]">`** — a flat prop, folded into
  `theme.anchor`, for a design-system component composing over this one
  (CHT-SI17). `theme={{ anchor }}` worked already; the flat prop exists so a
  wrapper need not know which option object the field lives in, and it WINS
  over the theme object as the more specific statement. An absent prop leaves
  `theme.anchor` alone rather than blanking it.
- **Most `<ChatlyLauncher>` users need neither.** Owner mode forces
  `theme.hideLauncher`, and the widget now anchors the panel to whichever
  element called `open()` — this button. Reach for `anchor` when the panel
  should clear something else, such as a sticky bar the button sits in.
- The per-category **`storage={{ functional, analytics, marketing }}`** object
  is pinned by a test, in both directions: it compiles as a prop and arrives in
  `init` with all three categories intact. It was already typed through
  `Partial<ChatlyEmbedOptions>`; what was missing was evidence.
- `consent` / `consentCategory` are still **not** implemented. They are blocked
  on Cookie Munch's category registry and SuiteConsent v1.

## 0.8.0 — 2026-10-19

**This package's own source did not change.** `ChatlyWidgetProps extends
ChatlyEmbedOptions` and `useChatly()` returns the element package's `controls`
object, so everything 0.8.0 of `@chatlychat/widget-element` added arrives here
by re-export. The release exists because `pnpm publish` rewrites
`workspace:*` to an EXACT version at pack time, so this package's pin is what
decides whether a React consumer can reach it at all — the same reason 0.7.0
existed.

What a React consumer gets:

- **`useChatly().setTheme({ colorScheme: 'dark' })`** — repaint an open panel
  with no re-mount and no network request. A changed `theme` PROP still
  re-initialises; call the method for a light/dark switch and leave the prop
  alone. Why the prop is not routed through it is in the element package's
  entry.
- **`visitor={{ getToken }}`** for an OIDC channel, and `visitor.userToken`
  for the raw token. Prefer the provider: a token lives ~60 seconds and the
  widget re-sends an identity on every `init`, so a string captured in a
  render is dead by the next one. Nothing minted is ever stored.

## 0.7.0 — 2026-10-19

**This package's own source did not change. The release exists because its
dependency pin is what decides whether `@chatlychat/widget-element@0.7.0`
reaches a React consumer at all, and at 0.6.0 the answer was never.**

`ChatlyWidgetProps extends ChatlyEmbedOptions`, so this package's public prop
type IS the element package's option type — it is re-exported, not restated.
But `pnpm publish` rewrites `workspace:*` to an **exact** version at pack time,
and `@chatlychat/widget-react@0.6.0` therefore went to the registry carrying
`"@chatlychat/widget-element": "0.6.0"`. A consumer on the React wrapper got
that version pinned, and nothing they could do short of an override would move
it. So the two things 0.7.0 of the element package added were, for React:

- `identityFallback="anonymous"` — a type error on `<ChatlyWidget>`, even
  though `optionsFrom` spreads every unknown prop straight into `init` and the
  runtime would have honoured it.
- `storage="on-open"` — a type error for **the widget's own new default**. The
  union was `'allow' | 'deny'`, so the one mode that stores nothing until the
  visitor asks for chat could not be written down in a React prop.

### Changed

- Requires `@chatlychat/widget-element@0.7.0` (exact, as always — see below).
  Upgrading gives `identityFallback`, `storage: 'on-open'`, and the
  `identity_rejected` / `identity_missing_hash` error codes on the existing
  `onError` prop.

### Changed behaviour you did not opt into

**The widget's default storage mode is now `'on-open'`**, from the element
package and the bundle underneath it rather than from anything here. An
embed passing no `storage` prop writes nothing to the device and sends no
visit telemetry until the visitor opens the panel. Pass `storage="allow"` for
the old eager behaviour. Your own `track()` calls are never gated.

### A note on the pin, since it is the reason this version exists

The dependency stays `workspace:*` — an exact pin on the published artifact —
deliberately, not by omission. `startWidget`'s refcounting and deferred
teardown are module-level state, so two copies of `@chatlychat/widget-element`
on one page are two independent lifecycles: the second consumer's `unmount`
cannot see the first one's mount. An exact pin is what guarantees the wrapper
and the element it was tested against are the same instance.

The cost is that this package must be re-released for every element release,
which is what 0.6.0 failed to do. It also means a consumer who depends on
`@chatlychat/widget-element` directly must keep that range able to resolve to
the same version this wrapper pins, or npm installs both and the refcount
splits. Keep the two versions equal.

## 0.6.0 — 2026-10-16

### Added

- An `onConversationChanged` prop on both components, and `setOffset` on
  `controls`. Requires `@chatlychat/widget-element@0.6.0`; `react` is still a
  **peer** dependency.

## 0.5.0 — 2026-10-16

### Changed

- **`<ChatlyLauncher publicId>` now preloads the bundle for a returning
  chatter.** Its owner-mode `lazy` default moved from `'manual'` to
  `'launcher'`, so a reply that arrived while the tab was closed reaches
  `onUnread` without the visitor clicking (Numera NCH-18). A first-time
  visitor still pays for nothing but the loader: owner mode forces
  `theme.hideLauncher`, so `'launcher'` and `'manual'` arm the same single
  trigger and differ in exactly one branch — the returning chatter.
- An explicit `lazy="manual"` is honoured unchanged and still means "load
  nothing until I call `load()`". The old default conflated the two, because
  `props.lazy ?? 'manual'` produced the same value either way; a default must
  not make a promise the host did not ask for.

### Added

- `setOffset` on `controls` and `panelOffsetY` in the theme keys.

### Also in this release

- **`<ChatlyLauncher publicId>` preloads the widget for a returning chatter**
  (NCH-18). Its owner-mode default for `lazy` moved from `'manual'` to
  `'launcher'`, so a visitor this browser already holds a conversation for
  gets `widget.js` on mount instead of on their first click.

  `'manual'` is the one lazy mode that deliberately refuses to load for a
  returning chatter — its promise is that nothing loads until you call
  `Chatly('load')` — and a wrapper had chosen it on your behalf. So someone
  who asked a question yesterday and got an answer overnight came back to a
  plain button: no badge, no thread, and a reply that stayed invisible, since
  counting unread needs the bundle and the bundle was what nothing fetched.

  **Nothing changes for a first-time visitor.** Owner mode also sets
  `theme.hideLauncher`, and the loader skips its stand-in launcher when that
  is set — so with no `mountTo`, `'launcher'` and `'manual'` arm the same
  single trigger (the queue carrying this button's own `load` and `open`) and
  differ in that one case. A visitor who never touches the button still pays
  for the ~2 KB loader and nothing else.

  **If you want the old behaviour, pass `lazy="manual"` explicitly.** An
  explicit `'manual'` was always honoured and still is: the default changed,
  the mode did not. `Chatly.hasSession()` is how you make the call yourself —
  but read the timing note, because `loader.js` is what defines it and that
  tag is `async`.

  One other consequence of the mode, for the few hosts that pass
  `theme={{ hideLauncher: false }}` to get two launchers: that is also what
  suppresses the stand-in, so the loader now paints its placeholder bubble
  beside your button until the real one arrives.

- Docs: the lazy table in the README said `'manual'` fetches nothing while the
  guide said a returning chatter loads eagerly. Both were presented as
  unconditional and only one could be true. Every table now carries the
  exception on the `'manual'` row, and the README has the by-hand recipe.

## 0.4.0 — 2026-10-16

- **Three new event props**: `onMessageAck`, `onMessageReceived` and
  `onUnread`, on both `<ChatlyWidget />` and `<ChatlyLauncher />`. All twelve
  of the widget's events now have a prop; nine did.

  The last line of the 0.3.0 entry below reads "There is no `unread` event to
  subscribe to today", which was already untrue when it shipped: the widget
  emitted one, replayed to a late subscriber, and it is the right number for a
  badge. The README's `UnreadBadge` section has been rewritten around it
  (`useChatlyEvent('unread', …)` plus `getUnreadCount()` for first paint);
  what was still missing, until now, was the prop.

- The two components' handler plumbing moved into one module and takes its
  names from `@chatlychat/widget-element`'s `EVENT_HANDLERS`, so a widget
  event added later reaches a React prop with no edit in this package.

- `ChatlyMessageAckEvent` and `ChatlyUnreadEvent` are re-exported from the
  package root, so the three new props can be typed without reaching into
  `@chatlychat/widget-element`.

- Requires `@chatlychat/widget-element@0.4.0`, which is where the three
  events are forwarded from. `react` is still a **peer** dependency.

## 0.3.0 — 2026-10-15

- `nonce` on `<ChatlyWidget />` and `<ChatlyLauncher />`: the page's CSP
  nonce, for an app served `script-src 'nonce-…'` with no `'unsafe-inline'`.
  Passed to the embed lifecycle, which stamps the `loader.js` script and
  publishes the value on the loader shim. Optional; absent-by-default
  behaviour is unchanged. Not sufficient on its own — see the note in
  `@chatlychat/widget-element`'s changelog about the other two injection
  points.
- README fix: the `UnreadBadge` example counted `message` events, which fire
  only when the VISITOR sends something — an agent's reply does not fire one,
  so the example never counted a reply. Replaced with
  `@chatlychat/sdk-js`'s `unreadCount()`, plus the caveat that decides whether
  the number is right: the headless client keeps its own visitor session, so
  it has to be `identify()`-ed with the same identity as the widget, and an
  anonymous visitor's two sessions are two different contacts. There is no
  `unread` event to subscribe to today.

## 0.2.0 — 2026-10-14

- `<ChatlyLauncher />`: render your own button and boot the widget on demand.
  With a `publicId` it owns the widget with `lazy: 'manual'`, so `widget.js`
  (~44KB gzipped) is not fetched until a visitor uses the button; without one
  it is a control for a widget `<ChatlyWidget />` already mounted. Hover and
  focus prefetch the bundle. In owner mode it sets `theme.hideLauncher` so you
  do not get two launchers.
- `lazy` on `<ChatlyWidget />` (and `<chatly-widget lazy>`): `false` by
  default, so every existing embed is unchanged. See the README for the four
  modes and the two costs.
- `@chatlychat/widget-react/server`: `chatlyUserHash(secret, externalId)` for
  identity verification. A SEPARATE entry point, pointed at a throwing stub
  under the `browser` export condition and refusing to run if it finds a
  `window` — the IDV secret is a server secret, and a helper that invited it
  into a bundle would make identity verification worse than absent.

## 0.1.2 — 2026-10-13

- Release note: this is the version ON npm. `0.1.3` was accepted by npm and
  never completed — "staged" — so it is unusable and can never be published;
  the next release skips it.

- Metadata only; no code change. `repository` pointed at
  `github.com/livechat/platform` (a 404) rather than at this package's own
  repo. Corrected in-tree earlier, but npm freezes metadata per version, so it
  took this publish to reach the registry. Depends on
  `@chatlychat/widget-element@0.1.1`, republished for the same reason.

## 0.1.0 — unreleased

- Initial release: `<ChatlyWidget />`, `useChatly()`, `useChatlyEvent()`.
- React 18 StrictMode safe (one boot, not two), tears the widget down on
  unmount, and turns an `identity`/`locale` prop change into `identify()` /
  `setLocale()` rather than a re-init.
