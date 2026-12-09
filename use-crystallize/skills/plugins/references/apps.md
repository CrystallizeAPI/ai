# Apps

An **App** is a tenant's own web page, framed in the Crystallize App. It is a name, an https `baseUrl` and a list of
entry points, nothing more: no manifest, no revisions, no approval, no install step, no scopes and no Backend Token.
Apps are registered per tenant on the Core API.

**Pick an App** for a tenant's own view: a dashboard, a report, an import screen, or a replacement for one of the
App's views. **Pick a plugin** when the view must call Crystallize as the signed-in user (an App brings its own
credentials), carry encrypted secrets, or be installed on more than one tenant.

## Register an App

Apps live on the Core API (`https://api.crystallize.com/@<tenant>`). The tenant comes from the URL.

```graphql
mutation CreateApp {
    createApp(
        input: {
            name: "Stock dashboard"
            identifier: "stock-dashboard"
            baseUrl: "https://admin.example.com/apps/stock"
            entryPoints: [
                { placement: "orders/order/top/inline", target: "/order-stock" }
                { placement: "customers/customer/sidebar-top/inline", target: "/customer-stock" }
            ]
        }
    ) {
        ... on App {
            identifier
            baseUrl
            entryPoints {
                id
                placement
                target
            }
        }
        ... on BasicError {
            errorName
            message
        }
    }
}
```

- **`baseUrl` must be https.** `http://localhost:3000` is refused. Deploy the page, or put a tunnel in front of the
  dev server, before you register it.
- **`identifier` is optional** and derived from `name` when left out. `DuplicateAppIdentifierError` means it is taken.
- **Entry points** have the plugin shape: `placement`, `target` (a path under `baseUrl`, starting with `/`), optional
  `label` and `icon`. The server assigns each an `id`.
- **Update and delete by identifier**: `updateApp(identifier, input: { name, baseUrl, entryPoints })` and
  `deleteApp(identifier)`. `entryPoints` on update replaces the whole list. Read them with `app(identifier)` and
  `apps`. The App's **Settings → Apps** does the same in a form, with a placement picker.

## Placements

An App can use every placement a plugin can (see the [Placements](../SKILL.md#placements) table and the contract's
[Entrypoints](plugin-contract.md#entrypoints) section for sizes), except `plugins/page/full` and
`apps/plugin/content`, which only plugins fill.

- **On a full-view placement** (`orders/full`, `flows/full`, `catalogue/home/content`, `shapes/home/content`) an App
  goes before any plugin, so declaring `orders/full` replaces everything under Orders for every user of the tenant.
  If its frame fails to load, the App tries the next candidate and then shows its own view.
- **Everywhere else** plugins come first, then Apps.
- An App also gets an entry in the App's Apps menu, at `/apps/app/<identifier>`, framing `baseUrl` itself.
- Users whose role lacks `apps.read` see no App frames, on any placement.

There is no `configurationSchema`, so the `x-entryPoints` initial-size settings plugins have don't exist for Apps:
frames start at the placement's default size.

## What the framed page receives

For an entry point, the App asks the Core API for a signed URL (`issueAppSessionUrl(identifier, entryPointId)`) and
loads it:

```text
https://admin.example.com/apps/stock/order-stock?placement=orders%2Forder%2Ftop%2Finline&entryPointId=<id>&crystallizeSignature=<JWT>
```

That is `baseUrl` + the entry point's `target`, with `placement`, `entryPointId` and `crystallizeSignature`. The
`/apps/app/<identifier>` page loads `baseUrl` with only `crystallizeSignature`.

The page then talks to the App over [`@crystallize/plugin-signal`](../SKILL.md#talk-to-the-app-from-the-iframe), the
same channel plugins use: send `ready`, and the App answers with `setEntityContext` (the order, customer, item or
other entity behind the frame) and sends it again whenever it changes. `notifyHeight`, `promoteToDialog`,
`navigateTo` and the other methods work as for plugins. The `/apps/app/<identifier>` page uses the older
`@crystallize/app-signal` instead.

The entity context is not in the URL: read it from the channel, not from query parameters.

## Verify the signature

`crystallizeSignature` is an HS256 JWT signed with the tenant's `signatureSecret`. It expires **30 seconds** after it
is issued, so verify it when the page loads and start your own session from there.

| Claim                          | Value                                                                                                                                                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aud`                          | `app`                                                                                                                                                                                          |
| `iss`, `sub`                   | `crystallize`, `signature`                                                                                                                                                                     |
| `userId`                       | The signed-in user                                                                                                                                                                             |
| `tenantId`, `tenantIdentifier` | The tenant                                                                                                                                                                                     |
| `hmac`                         | SHA-256 hex of `JSON.stringify({ url, method: "GET", body: null })`. `url` is the loaded URL without `crystallizeSignature`; on `/apps/app/<identifier>` it is `baseUrl` exactly as registered |
| `iat`, `exp`                   | Issue and expiry time                                                                                                                                                                          |

Check the `hmac` to make sure the token was issued for this URL, so a token from one entry point can't open another.

**Verify on the server** and read the secret there, from the Core API:

```graphql
query Secret {
    tenant {
        ... on Tenant {
            signatureSecret
        }
    }
}
```

The field is empty unless the caller may read the tenant's secrets. Treat it like any secret: server-side only.
`regenerateTenantSecrets(input: { signatureSecret: true })` rotates it.

## Allow the App to frame the page

The page must allow `https://app.crystallize.com` as a frame ancestor. A page component can't set response headers,
so in Next.js put it in `next.config` `headers()` (or the proxy), scoped to the App's routes:

```js
// next.config.mjs
export default {
    async headers() {
        return [
            {
                source: "/apps/:path*",
                headers: [{ key: "Content-Security-Policy", value: "frame-ancestors https://app.crystallize.com" }],
            },
        ];
    },
};
```

Keep the rest of the site at `frame-ancestors 'self'` (or `none`). A frame the browser blocks this way shows up
blank: the App can't tell it failed, so on a full-view placement it does not fall back to its own view.

## Apps on older tenants

Apps were registered on the PIM API (`https://pim.crystallize.com/graphql`, `app { create, update, delete, get,
getMany }`) before the Core API had them. Both APIs read and write the same Apps, so existing ones show up on the
Core API as they are, with no entry points until you add them. The PIM API does not know about entry points: use the
Core API for new work.

## Custom views (tenant frontends)

Custom views, the tenant's list of frontends as `{ name, url }`, are tenant preferences and are registered only on
the PIM API: `tenant { setPreferences(tenantId, input: { frontends: [{ name, url }] }) }`. The argument is
`tenantId`. Read them back with `tenant { get(id) { preferences { frontends { name url } } } }`.

## Apps versus plugins

| Need                                       | App                                                | Plugin                                       |
| ------------------------------------------ | -------------------------------------------------- | -------------------------------------------- |
| Placements in the App                      | Entry points, every placement but the plugin pages | Entry points, every placement                |
| Know the item, order or customer on screen | Yes, over `plugin-signal`                          | Yes, in the payload and over `plugin-signal` |
| Call Crystallize APIs as the user          | No: bring your own credentials                     | Yes, with the per-load Backend Token         |
| Secrets                                    | Your own, on your server                           | Encrypted to your key, per installation      |
| Registration                               | Core `createApp`, per tenant                       | `/@me` plugin, revision, approval, install   |
| Signature                                  | JWT signed with the tenant's `signatureSecret`     | JWE payload encrypted to your key            |
| On full-view placements                    | Goes first                                         | After any App                                |
