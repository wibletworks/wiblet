# Signing in with an authenticator

For anyone whose Wiblet asks for a code at every sign-in. Most don’t: it is off until whoever runs the installation turns it on. An authenticator is an app that shows a new six-digit code every 30 seconds. Many password managers have one.

## Join with a link

1. Open the link that an owner gave you, and choose a password of at least 16 characters.
2. Under **Set up your authenticator** is a key. In your app, add an account and type the key. On the device that has the app, **Add it to an app on this device** can do that for you.
3. Type the code that the app shows, and choose **Join**.
4. Wait until the app shows a new code, then sign in with your email address, your password and that code.

The key is for you alone. Don’t send it to anyone, also not to the owner who invited you. If you reload the page before you finish, it shows another key. Remove the first from your app and add the new one.

## If you have one already

A link for a new password, or a second invitation, doesn’t change your authenticator. It asks for the code your app shows now.

## Change your password

Under your name, **Change password** also asks for the code your app shows now. If you just signed in, wait for the next one. You stay signed in here, and are signed out everywhere else. Your authenticator stays the same.

## If you lost it

1. Contact whoever runs the installation. They have to make sure that it’s you, and then give you a **recovery code**. It works once, for 15 minutes. An owner can’t make one.
2. On the sign-in page, open **Lost your authenticator?** and choose **I have a recovery code**. Type your email address, your password and that code.
3. Add the new key to your app, type the code that it shows, and choose **Replace my authenticator**.
4. Wait until the app shows a new code, then sign in with it.

Your old authenticator works until step 3 is done. After that it doesn’t, and you are signed out everywhere. If you are an owner, connect your agents again. After five wrong tries you need another recovery code. **If you lost your password too, nobody can let you back in yet.**

For whoever runs the installation: [the command, and what to check first](reference/commands.md#wiblet-recover-authenticator-email).

## If something goes wrong

| What happened | What to do |
| --- | --- |
| A code isn’t accepted | Each works once and for 30 seconds. Use the next one. If none works, set the clock of that device to change by itself |
| **Too many wrong codes** | Wait 5 minutes |
| There was no clear answer | Try again with the same password and a new code. If the link was used by then, you are asked to sign in |
| You lost the app or the device | [Get a recovery code](#if-you-lost-it). A link from an owner can’t replace an authenticator |

For owners: give someone their link yourself, and only to them. Until they use it, whoever holds it can join in their place. [Everything else about people](user-guide.md#people).

For developers: [the requests and what is stored](../apps/server/README.md#joining-with-an-authenticator).
