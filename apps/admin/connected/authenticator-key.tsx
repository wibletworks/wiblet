/** A key that someone types into their authenticator app. It is only ever shown to them. */
export function AuthenticatorKey({ secret, email }: { secret: string; email: string }) {
  return <>
    <p>Every sign-in here needs a code from an authenticator app. In the app, add an account and type this key. Never give it to anyone.</p>
    <pre>{secret.replace(/.{4}(?=.)/g, '$& ')}</pre>
    <p><a href={`otpauth://totp/${encodeURIComponent(`Wiblet:${email}`)}?secret=${secret}&issuer=Wiblet`}>Add it to an app on this device</a></p>
  </>;
}
