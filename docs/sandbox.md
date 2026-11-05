# Interactive HTML sandbox

Interactive HTML is experimental, workspace-owner opt-in, and **off by default**. Native
Mermaid, Vega-Lite, SVG, tables and calculators remain preferable. Turning it on offers
`make_html_visual` and `update_html_visual`; neither is offered while off. Execution also
checks the current setting. Native visual tools reject HTML. Newly opened HTML displays its text
equivalent while disabled; enabling it still requires a separate **Run widget** click.

## Boundary

Model source is never inserted into the parent DOM. It is rendered only through `srcdoc` in
an iframe with exactly `sandbox="allow-scripts"`. There is no `allow-same-origin`, forms,
popups, top-navigation, downloads or modals permission. Its origin is opaque; parent DOM,
parent cookies, parent storage and the frame's own origin storage are inaccessible.
Referrers are disabled. No transcript, auth token, user profile or other parent state is
passed to the frame. The model can still put information from its context in its source;
this is not a data-loss-prevention filter and the user should review what they run.

The first active markup in the generated document is a CSP meta element:

```
default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';
img-src data:; font-src data:; connect-src 'none'; frame-src 'none';
child-src 'none'; form-action 'none'; worker-src 'none'; object-src 'none';
base-uri 'none'; manifest-src 'none'
```

The server parses HTML (parse5), allows a small HTML element/attribute set, removes base,
meta, frame, object, embed, link, form, foreign SVG/MathML and URL-bearing attributes, and
allows image sources only for base64 raster data. Obvious URL schemes, protocol-relative
URLs, CSS imports and escapes are refused. Source is capped at **100,000 UTF-8 bytes** both
before and after serialization. Inline CSS, JavaScript and event-free button controls work;
external libraries do not. These checks are defense in depth, **not a JavaScript verifier**.
Script-created elements and dynamically constructed URLs remain possible.

A fresh random per-render nonce and a **MessageChannel transferred to that iframe's
contentWindow** bind the bridge. There is no parent window-message command handler. The
frame receives only its own previously saved bounded state. Incoming messages must have
exactly three fields and the matching nonce:

- `{nonce, type:"resize", height}`: finite height between 120 and 800 pixels.
- `{nonce, type:"save", state}`: JSON of at most 8,192 UTF-8 bytes, depth at most 12,
  arrays/objects at most 256 entries, finite numbers, no prototype-related keys.

The parent ignores malformed messages and closes the frame after more than 60 messages per
second. Widget state is saved **locally on this browser**, keyed by artifact id and immutable
version. It is not synced to the server. Widget code can use `nook.resize(height)`,
`nook.saveState(value)` and `nook.onState(callback)`. There are no fetch, tool, notification,
conversation, file, clipboard or parent-DOM operations in this bridge. Closing/Stop unmounts
the iframe and closes its channel; Reload creates a new frame, port and nonce. Opening the
phone sheet unmounts the inline frame, so only one copy runs. A subsequent frame load revokes
the bridge and stops the frame.

## What this does not prevent

**CSP does not reliably block the frame's own navigation.** Script can construct a URL and
assign `location`, or create an equivalent link/refresh. This may send data to an external
server before the parent observes the load. A navigation to the app's own origin can also
carry browser cookies on the HTTP request even though the original frame could not read
them. Authentication, Origin/CSRF checks and no-side-effect GET routes remain necessary.
Removing the frame on load cannot undo that first request. Do not describe this as “no
network” or an exfiltration-proof sandbox.

This implementation uses the requested same-site `srcdoc` with an opaque origin. It does
**not** implement PLAN-v3's stronger separate cookieless serving domain. A separate isolated
origin, restrictive browser/network egress policy, and a browser process with independent
resource limits are appropriate before treating hostile code as safe. A separate domain
alone still does not prohibit arbitrary navigation/exfiltration.

**Infinite loops / CPU or memory exhaustion:** HTML sandbox flags are not resource limits.
A script can monopolize a renderer. Some browsers schedule an opaque sandbox separately;
others can freeze the parent too, making Stop unavailable. No portable parent-responsiveness
guarantee is possible with arbitrary scripts and srcdoc alone. Keep this feature opt-in,
click-to-run, avoid untrusted widgets, and close/reopen the tab if the renderer hangs. Strong
availability isolation needs a separate process/remote execution design; a JS timeout in the
same renderer cannot solve this. The automated test records this outcome instead of hiding
it. The Stop control is effective when the parent remains runnable.

A widget can display deceptive UI, ask for secrets, retain explicitly entered data in its
bounded state, or deliberately send it through self-navigation. The badge is a boundary
label, not a trust endorsement. Never enter credentials or sensitive information in a widget.
Browser vulnerabilities and side channels are outside this boundary.

## Verification

`node tests/step4-unit.mjs` covers source/UTF-8 caps, URL/markup rejection, CSP ordering,
nonce/shape/resize/state validation, keyring behavior and a local fake encrypted push service.
`node tests/step4-browser.mjs` (with the assigned dev server on 5202) exercises the actual
model tool and immutable artifact, opaque-origin parent/own cookie and storage reads,
fetch/XHR/WebSocket, forms, popups and top navigation, reload/state/Stop, desktop/phone views,
self-navigation (expected to escape CSP), and an unbounded loop. Browser tests intentionally bypass the static filter for CSP abuse
cases. Results and screenshots are written to `tests/evidence/step4/`. Phone screenshots use
Chrome's mobile viewport, **not an iOS device**. Browser isolation and delivery behavior must
still be checked on the deployed browsers.

Reference: [HTML iframe sandbox semantics](https://html.spec.whatwg.org/multipage/iframe-embed-object.html).

Observed in headless Chrome on 2026-11-05: all listed cookie/storage/connect/form/popup/top
navigation checks blocked; **an infinite loop froze the parent renderer** (`loopResponsive:false`).
The requested parent-remains-responsive property is not achieved by this srcdoc architecture.
Do not enable this feature for hostile scripts on that assumption.
