# Sign-in providers

How to set up the providers that people use most, so that they can sign in to Wiblet with accounts they have already. [Signing in](signing-in.md) says what happens after that.

In these examples your admin is at `https://admin.example.com`. **Settings**, **Sign in** shows your own addresses, with a button to copy each one.

| Provider | The address Wiblet needs | Tried |
| --- | --- | --- |
| [Microsoft Entra ID](#microsoft-entra-id) | `https://login.microsoftonline.com/<tenant ID>/v2.0` | Address only |
| [Google Workspace](#google-workspace) | `https://accounts.google.com` | Address only |
| [Okta](#okta) | `https://<your name>.okta.com` | No |
| [Auth0](#auth0) | `https://<your domain>.auth0.com` | No |
| [JumpCloud](#jumpcloud) | `https://oauth.id.jumpcloud.com` | No |
| [OneLogin](#onelogin) | `https://<your name>.onelogin.com/oidc/2` | No |
| [Cloudflare Access](#cloudflare-access) | `https://<team>.cloudflareaccess.com/cdn-cgi/access/sso/oidc/<client ID>` | No |
| [Authentik](#authentik) | `https://auth.example.com/application/o/<slug>/` | Yes, 2026.11 |
| [Keycloak](#keycloak) | `https://auth.example.com/realms/<realm>` | Yes, 26.8 |
| [Authelia](#authelia) | `https://auth.example.com` | Yes, 4.39 |
| [Pocket ID](#pocket-id) | `https://id.example.com` | Yes, 3.6 |
| [Kanidm](#kanidm) | `https://idm.example.com/oauth2/openid/<client name>` | Yes, 1.12 |
| [Zitadel](#zitadel) | `https://<your name>.zitadel.cloud` | No |
| [GitLab](#gitlab) | `https://gitlab.example.com` | Yes, 19.7 |

- **Yes:** we ran that version, signed in to Wiblet with it, and checked that someone without access stays out, where the provider can do that.
- **Address only:** Wiblet read the provider’s real settings. Nobody signed in with it.
- **No:** the steps come from the provider’s own documentation, in December 2026.

Something different for you? [Tell us](https://github.com/wibletworks/wiblet/issues), above all if you got one going that says No.

## What they all have in common

- **The kind of app is a web app with a secret.** Providers call it web, confidential or server-side. Not a single-page app, a native one or a public client.
- **The redirect URI** is `https://admin.example.com/signed-in`, with no `/` at the end.
- **The scopes** are `openid`, `profile` and `email`. Nobody can join without an email address.
- **Wiblet sends the secret in the body of the request.** If the provider asks for an authentication method, it’s `client_secret_post`, often just called **POST**.
- **Everyone that the provider lets in can join, edit and publish.** So each example says how to choose who that is. Do that part before you save it in Wiblet.
- **Saving checks the address, and the client ID and secret if the provider says whether they’re right.** Microsoft doesn’t. So sign in once in a private window, to be sure. Keep passwords on until it works, and connect your own account first: press your name at the bottom of the menu, then **Connect**.

## Hosted

### Microsoft Entra ID

For Microsoft 365 work accounts. In the [Entra admin center](https://entra.microsoft.com):

1. Open **Entra ID**, **App registrations**, and press **New registration**. Call it Wiblet, and choose **Accounts in this organizational directory only**.
2. Under **Redirect URI**, choose **Web** and put `https://admin.example.com/signed-in`. Press **Register**.
3. Copy the **Application (client) ID** and the **Directory (tenant) ID** from its **Overview**.
4. Under **Certificates & secrets**, press **New client secret**. Copy its **Value**, not its ID. It’s only shown now.
5. Under **API permissions**, press **Add a permission**, **Microsoft Graph**, **Delegated permissions**, and add `openid`, `profile` and `email`. Then press **Grant admin consent**.
6. **Choose who gets in.** Open **Entra ID**, **Enterprise apps**, Wiblet, **Properties**, and set **Assignment required?** to **Yes**. Then add people under **Users and groups**. Without this, everyone in your organization can join, guests too.
7. In Wiblet, the address is `https://login.microsoftonline.com/`, your tenant ID, then `/v2.0`. The client secret is the **Value** from step 4.

What to know:

- **Use your tenant ID, never `common`, `organizations` or `consumers`.** Those aren’t for one organization, so Wiblet doesn’t take them. `consumers` would let in anybody with a personal Microsoft account. Keep the `/v2.0` too.
- **Global Administrators always get in,** assigned or not. So don’t test step 6 with one.
- **Adding a whole group** needs Entra ID P1 or P2, and people in a group inside that group don’t count.
- **“Need admin approval”** means that step 5 isn’t done. With assignment on, people can’t agree to it themselves.
- **AADSTS50105** means that the person isn’t assigned.
- **“Didn’t give Wiblet your email address”** means that the account has none. Fill in **Email** on the person’s page in Entra.
- **The secret runs out,** after 24 months at most. Note the date. When sign-in stops, make a new one and put it in Wiblet.

### Google Workspace

For a company on Google Workspace or Cloud Identity. In the [Google Cloud console](https://console.cloud.google.com), in a project that belongs to your organization:

1. Open **Google Auth Platform** and fill in the app’s name.
2. **Choose who gets in.** Under **Audience**, choose **Internal**. Then only people in your organization can sign in.
3. Under **Clients**, press **Create client** and choose **Web application**. Under **Authorized redirect URIs**, put `https://admin.example.com/signed-in`.
4. Copy the client ID and the client secret. The secret is only shown now.
5. In Wiblet, the address is `https://accounts.google.com`.

What to know:

- **Never use External.** It lets in anybody with a Google account. Leaving it in testing doesn’t help, because Google doesn’t hold apps that only ask for a name and an email address to the list of test users. If you can’t choose **Internal**, the project isn’t in an organization, so use another provider.
- **Internal is everyone in the organization.** For fewer people, put [Cloudflare Access](#cloudflare-access) or one that you run yourself in between.
- **`redirect_uri_mismatch`** means that the address in step 3 is different, or new. Google can take from 5 minutes to a few hours to notice a change.
- **A client that nobody uses for six months is deleted.** Google emails you 30 days before.

### Okta

1. In the Admin Console, open **Applications**, **Applications**, and press **Create App Integration**. Choose **OIDC**, then **Web Application**.
2. Leave the grant type at **Authorization Code**. Under **Sign-in redirect URIs**, put `https://admin.example.com/signed-in`.
3. **Choose who gets in.** Under **Assignments**, limit it to the groups that may use Wiblet. What’s chosen to begin with is everyone in your organization.
4. Save it, and copy the client ID and the client secret from the **General** tab.
5. In Wiblet, the address is your Okta address, such as `https://acme.okta.com`. Leave out the `-admin` that the Admin Console has.

What to know:

- **Leave out `/oauth2/default` too.** That’s another server, with access rules of its own, and in production it’s an add-on.
- **Federation Broker Mode** switches off assigning people by hand. Leave it off for Wiblet.
- **If Okta has your own domain,** the address is the one that the **Issuer** setting on the app has.

### Auth0

1. Open **Applications**, **Applications**, press **Create Application**, and choose **Regular Web Applications**.
2. In its **Settings**, put `https://admin.example.com/signed-in` under **Allowed Callback URLs**, and save.
3. **Choose who gets in.** By itself, Auth0 lets people sign up. Turn on **Disable Sign Ups** in the settings of the database connection, and switch off the social connections for this application. A connection’s settings count for every application that uses it.
4. Copy the client ID, the client secret and the domain.
5. In Wiblet, the address is `https://` and the domain.

### JumpCloud

1. In the Admin Portal, open **Access**, **Applications**, press **Add application**, and choose **Custom application**, then **OIDC**.
2. Under **Redirect URIs**, put `https://admin.example.com/signed-in`. For the client authentication type, choose **Client Secret POST**. The login URL is `https://admin.example.com/`.
3. Under the standard scopes, tick **Email** and **Profile**.
4. Press **Activate**, and copy the client ID and the client secret. The secret is only shown now.
5. **Choose who gets in.** Nobody does until you give them the application.
6. In Wiblet, the address is `https://oauth.id.jumpcloud.com`. If your account is in the EU it’s `https://oauth.id.eu.jumpcloud.com`, and in India `https://oauth.id.in.jumpcloud.com`.

`invalid_client` in Wiblet’s log can mean that the address is for another region.

### OneLogin

1. In the Administration panel, add an application. Search for **OIDC**, and choose **OpenId Connect**.
2. In its configuration, put `https://admin.example.com/signed-in` as the redirect URI.
3. On its **SSO** tab, change **Token Endpoint Authentication Method** to **POST**. Copy the client ID and the client secret there.
4. **Choose who gets in.** Give the application to the people who may use Wiblet.
5. In Wiblet, the address is `https://acme.onelogin.com/oidc/2`, with your own name.

### Cloudflare Access

Useful in front of something else too: it can let people in with a code by email, with GitHub, or with whatever you’ve connected to Cloudflare, and its rules can name single people.

1. In the Zero Trust dashboard, open **Access controls**, **Applications**, and create a **SaaS** application with **OIDC**.
2. Choose the scopes `openid`, `email` and `profile`. Under **Redirect URLs**, put `https://admin.example.com/signed-in`.
3. Copy the client secret, the client ID and the **Issuer**. The secret is only shown now.
4. **Choose who gets in** with a policy, such as email addresses that end in your domain. Nobody gets in without one that allows them.
5. In Wiblet, the address is the **Issuer**. It has the client ID at the end.

## On your own server

Wiblet has to reach the provider over `https://`, with a certificate that it trusts. If you make your own certificates, start the admin with `NODE_EXTRA_CA_CERTS` set to the file with your authority’s.

### Authentik

1. In Authentik’s admin interface, open **Applications**, **Applications**, and press **New Application**. Remember the application’s **slug**, such as `wiblet`. Its **Launch URL** can be `https://admin.example.com/`.
2. Choose **OAuth2/OIDC** as the provider type, with a **Confidential** client.
3. Under **Redirect URIs**, choose **Strict** and put `https://admin.example.com/signed-in`. Leave the logout one empty. The scopes that Authentik starts with are the right ones.
4. Choose a **Signing Key**.
5. **Choose who gets in.** Under the application’s **Policy / Group / User Bindings**, add the group or the people that may use Wiblet. With nothing there, everyone in Authentik can join.
6. Copy the client ID and the client secret into Wiblet. The address is `https://auth.example.com/application/o/wiblet/`, with your own slug.

It also works without a signing key. If you add one later, or change to another kind, the next person who signs in is asked to try once more, and then it works.

### Keycloak

1. In your realm, open **Clients** and press **Create client**. Leave the type at **OpenID Connect**, and make the client ID `wiblet`.
2. Turn on **Client authentication**, and leave **Standard flow** on.
3. Under **Valid redirect URIs**, put `https://admin.example.com/signed-in`.
4. Copy the **Client Secret** from the **Credentials** tab.
5. In Wiblet, the address is `https://auth.example.com/realms/`, then the realm’s name. An old Keycloak has `/auth` before `/realms`.

**Choose who gets in.** Everyone in the realm can join, so check that **User registration** is off in the realm’s settings. If only some of them may use Wiblet, give those a realm of their own.

Keycloak can also turn people away by role, with a [conditional flow](https://www.keycloak.org/docs/latest/server_admin/index.html#conditions-in-conditional-flows) of your own that ends in **Deny access**. Take care where you put it. When we added it after the password form, someone without the role was turned away there, but still got in if they were already signed in to Keycloak for something else.

### Authelia

Add this under `identity_providers`, `oidc` in Authelia’s configuration, beside the settings that you have there:

```yaml
authorization_policies:
  wiblet:
    default_policy: 'deny'
    rules:
      - policy: 'two_factor'
        subject: 'group:wiblet'
clients:
  - client_id: 'wiblet'
    client_name: 'Wiblet'
    client_secret: '$pbkdf2-sha512$…'
    authorization_policy: 'wiblet'
    redirect_uris:
      - 'https://admin.example.com/signed-in'
    scopes: ['openid', 'profile', 'email']
    token_endpoint_auth_method: 'client_secret_post'
```

- **The secret:** `authelia crypto hash generate pbkdf2 --variant sha512 --random` makes one. The digest goes in this file, and the password itself in Wiblet.
- **Choose who gets in** with the policy. This one lets in the group `wiblet`, with a second factor.
- **Don’t leave out the last line.** Without it, Authelia expects the secret in another place, and Wiblet can’t save it.
- **In Wiblet,** the address is Authelia’s own, such as `https://auth.example.com`.

### Pocket ID

1. Open **Administration**, **Clients**, and press **Add client**. Leave the type at **Confidential**.
2. Under **Callback URL**, put `https://admin.example.com/signed-in`, and press **Create client**.
3. Copy the client ID and the client secret. The secret is only shown now.
4. **Choose who gets in.** On the **Access** tab, under **Who can sign in**, tick the groups that may use Wiblet. A new client lets nobody in.
5. In Wiblet, the address is Pocket ID’s own, such as `https://id.example.com`. That’s the **Discovery URL** without `/.well-known/openid-configuration`.

### Kanidm

With Kanidm’s command line:

```sh
kanidm group create wiblet_users
kanidm group add-members wiblet_users sam
kanidm system oauth2 create wiblet Wiblet https://admin.example.com
kanidm system oauth2 add-redirect-url wiblet https://admin.example.com/signed-in
kanidm system oauth2 update-scope-map wiblet wiblet_users openid profile email
kanidm system oauth2 show-basic-secret wiblet
```

- **Choose who gets in** with the group. Only its members get the scopes, so everyone else is turned away.
- **In Wiblet,** the client ID is `wiblet`, the secret is what the last command shows, and the address is `https://idm.example.com/oauth2/openid/wiblet`.
- **Each person needs an email address:** `kanidm person update sam --mail sam@example.com`.

### Zitadel

On your own server, or at zitadel.cloud.

1. In a project, add an application. Choose **Web**, then **Code**.
2. Under the redirect URIs, put `https://admin.example.com/signed-in`.
3. Copy the client ID and the client secret.
4. **Choose who gets in.** In the project’s settings, turn on **Check Role Assignment on Authentication**. Then make a role in the project, and give it to the people who may use Wiblet.
5. In Wiblet, the address is Zitadel’s own, such as `https://acme.zitadel.cloud`.

### GitLab

For a GitLab that you run yourself.

1. In the **Admin** area, open **Applications** and press **New application**.
2. Under the redirect URI, put `https://admin.example.com/signed-in`. Leave **Confidential** on. **Trusted** saves people from being asked whether it’s all right.
3. Tick the scopes `openid`, `profile` and `email`, and save.
4. Copy the application ID, which is the client ID, and the secret.
5. In Wiblet, the address is GitLab’s own, such as `https://gitlab.example.com`.

**Everyone with an account on that GitLab can join.** We found no way to limit an application to some of them. So turn off sign-ups there, and don’t use gitlab.com, where anybody can have an account.

## Ones that don’t work

| Provider | Why |
| --- | --- |
| GitHub | It has sign-in for apps, but not OpenID Connect: it never says who someone is in the way that Wiblet needs |
| Apple | When an app asks for an email address, Apple sends its answer as a form, and Wiblet only takes it in the address |
| Discord | It doesn’t document signing in with OpenID Connect, and anybody can have an account |
| Anything with only SAML or LDAP | Wiblet doesn’t speak those |

To use one of these anyway, put a provider from this page in between. [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/github/), [Authentik](https://docs.goauthentik.io/users-sources/sources/social-logins/github/) and Keycloak can all let people in with GitHub. Choose who gets in there, because anybody can have a GitHub account.

## When it doesn’t work

| What you see | What to look at |
| --- | --- |
| “Wiblet couldn’t read the provider’s settings” | The address. Open the one that the message ends with: it should show a page of settings that starts with `{` |
| “… doesn’t take that client ID with that client secret” | Copy both again. If they’re right, the provider expects the secret another way: choose `client_secret_post` |
| The provider says that the redirect URI is wrong | It has to match to the letter, with `https://` and no `/` at the end |
| “Signing in with … didn’t work” | Try once more, because something may have changed at the provider. After that, Wiblet’s log says why. `invalid_client` or `unauthorized_client` is the client ID or the secret, such as one that has run out |
| “… didn’t give Wiblet your email address” | The account has no email address, or the scope `email` is missing |
| “… didn’t let you in” | The provider said no. Give the person access there |
| Nobody can sign in at all | [Turn passwords back on](signing-in.md#turn-passwords-off) |
