# Signing in

On your own computer, nobody has to sign in. Your name on what you change comes from git, and only that computer can open the admin.

Once you make an account, everybody signs in, and each change says who made it. [On a server](on-a-server.md), everybody signs in from the start.

## Turn on sign-in

1. Open **Settings**, **People** in the admin.
2. Fill in your name, your email address and a password of at least 10 characters.
3. Press **Turn on sign-in**.

You’re the first owner. Everyone can edit and publish, and owners also decide who can sign in and how. To make someone else an owner, open their page there and press **Make an owner**. **Who can do what** has the whole list.

Everyone sees each other’s names, but email addresses are shown only to owners, and to each person for their own account, so an editor or an agent never sees the whole team’s addresses.

Each website has its own people, because it has its own admin data.

## Invite someone

Press **Invite someone** at the top of **People**, say who it’s for, and send them the link yourself. Wiblet doesn’t send email. The link works once, for 7 days, and until then it’s a row in the list, where you can change the name or cancel it.

- **Someone forgot their password:** open their page, press **New password**, and send them that link. Using it signs them out everywhere else.
- **Someone’s name or email address changed:** open their page and press **Change name or email**. Their password stays the same. Everyone can change their own name under **Your account**.
- **Someone left:** open their page and press **Remove**, at the end. They’re signed out at once, and so are their agents. What they wrote stays, with their name. They can’t come back by themselves, with [an account elsewhere](#use-accounts-you-already-have) either, unless someone invites them.
- **Nobody can sign in:** run `npx wiblet password` in the website’s folder, with the admin running. It gives you a link to choose a new password, and turns passwords back on if they were off. On a server it’s `node apps/admin/src/main.ts password`. If there’s more than one person, add the email address: `npx wiblet password sam@example.com`. For the docs website, it’s `npm run password` in Wiblet’s folder.

After 5 wrong passwords, that address has to wait 15 minutes. People stay signed in for 30 days after they were last here.

## Use accounts you already have

Wiblet works with any OpenID Connect provider, such as Authentik, Keycloak, Google or Microsoft Entra. An owner sets it up under **Settings**, **Sign in**, where Wiblet tries it before saving it.

It needs four things: what people call it, its address, a client ID and a client secret. The provider asks for these in return. They’re on the same screen, with your own address filled in and a button to copy each one. If your admin is at `https://admin.example.com`:

| The provider asks for | Give it |
| --- | --- |
| Redirect URI, also called callback URL | `https://admin.example.com/signed-in` |
| Launch URL or home page, if it wants one | `https://admin.example.com/` |
| Scopes | `openid`, `profile` and `email` |
| Logout URI | Leave it empty. Wiblet has none |

The redirect URI has to match to the letter: `https://` and not `http://`, with no `/` at the end. On your own computer it’s `http://localhost:4700/signed-in`.

### Authentik

1. In Authentik’s admin interface, open **Applications**, then **Applications**, and make a new application with a provider. Remember the application’s **slug**, such as `wiblet`.
2. Choose **OAuth2/OpenID** as the provider type, with a **Confidential** client.
3. Under **Redirect URIs**, choose **Strict** and put `https://admin.example.com/signed-in`, with your own admin’s address. Leave the logout one empty. Under **Launch URL** in the application’s settings, you can put `https://admin.example.com/`. The scopes that Authentik starts with are the right ones.
4. Choose a **Signing Key**. Without one, Authentik signs in a way that Wiblet doesn’t accept.
5. Copy the client ID and the client secret into Wiblet. The address is `https://auth.example.com/application/o/wiblet/`, with your own Authentik’s address and slug.
6. Press **Continue with Authentik** to try it, in a private window. If your address there is the one you use here, Wiblet asks for your password once and connects the two.

### Who can come in

> **Everyone that the provider lets in can join,** and then edit and publish like anyone else here. So choose at the provider who may use Wiblet. In Authentik that’s under the application’s **Policy / Group / User Bindings**. With a provider where anybody can have an account, such as Google, limit it there first, or it lets in anybody.

- **Nobody becomes an owner that way.** An owner makes someone else one, on their page under **People**.
- **If your address already has an account here,** Wiblet asks for that account’s password once, and connects the two. Someone could give themselves your address at the provider, so the address alone isn’t enough. It doesn’t matter whether the provider says that it’s verified.
- **If you’re signed in here already,** open your account, by pressing your name at the bottom of the menu, and press **Connect Authentik**.
- **From then on** Wiblet knows you by your account at the provider, whatever happens to your address there.
- **Someone you remove** stays out, by their address and by their account at the provider. Invite them, and they’re let in again. Take them out at the provider too, because Wiblet only knows the account they used here.

If you set up a provider before Wiblet worked like this, people still need an invite. **Sign in** says so, and **Let everyone in** changes it. So does saving the provider again.

### Turn passwords off

Once your own account is connected, **Turn off passwords** leaves the provider as the only way in. If the provider ever stops working, `npx wiblet password` turns them back on.

## Agents

Each person [connects their own](connecting-an-agent.md), and an agent never does more than its person lets it. Whatever was connected before you turned sign-in on becomes yours. An agent can see who’s here, but can’t invite or remove anyone.
