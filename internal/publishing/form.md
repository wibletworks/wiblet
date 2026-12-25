# Declare a form and check its preview

This is a runnable, proposed interface for developers and coding agents. It implements the declaration and markup part of [the Forms design](../../docs/architecture/07d-what-g3-builds.md) in isolation. It does not change project imports, the editor, React rendering, publishing or submission handling. No site needs updating.

## Try a question

From the repository root with Node 24, run these commands. No server, site, credentials or dependencies are needed. All results stay in memory.

```sh
node --input-type=module <<'JS'
import { form, email, long } from './internal/publishing/form.ts';
const question = form('question', {
  to: 'forms.send',
  privacy: 'We use your email and question to reply to you.',
  fields: {
    from: email('Where can we reply?'),
    message: long('What would you like to know?'),
  },
});
console.log(question.id, Object.keys(question.fields));
JS
node --test internal/publishing/form.test.ts
```

Expect `question [ 'from', 'message' ]` and five passing checks. The [runnable fixtures](form.test.ts) include a four-field enquiry sharing the same visitor action. Their synthetic package projection exercises just the parts read by this builder. It cannot stand in for package validation.

## Page author contract

- Use `form(id, { to, privacy, fields })`. Each form needs a unique name and an existing visitor add action such as `forms.send`. Only the compiler supplies the address. An action URL, raw HTML attribute, hidden value or extra property is refused.
- Use `line(label)`, `email(label)`, `long(label)` or `date(label)`. All are required by default. Pass false as the second argument for optional fields, for example `date('Which day?', false)`. Declare 1–50 fields in display order. Follow the [build identifier limits](build.md). No uploads. A label and a privacy line each take 1–500 UTF-16 units of nonblank plain text without control, format or unpaired surrogate characters. Both are public and HTML-escaped. Never include private values.
- Explain use and retention in the privacy line. The short example illustrates syntax only. The builder displays that line before Send and associates it with the button. It cannot verify the statement's accuracy. Check the actual wording and retention with the owner. A loose privacy constant in an older example must be passed explicitly.
- Built-in field kinds must match their columns. Line maps to optional text storage, email to email and long to long. A column writable by a staff set action is unavailable. Other questions, including a date, can use a single answers column. Questions absent from the schema must never become record columns by copying submitted keys.

## Compiler boundary

[compileForms](form.ts) takes a trusted host object, an ordered list of plain declarations and an optional mode. Supply a compiler version, drawing digest, exact plugin pin and stationary file map as `{ compiler, draw, pin, files }`. Use one already validated contract-1 data package. The host obtains the pin from the validator over those same bytes. This helper rechecks the package digest and identity. It does not validate the package or load its code. Only pass bounded plain data from an isolated parser. Reject repeated object keys before conversion into JavaScript objects, where they can be lost.

The result has a private frozen `snapshot` and one HTML fragment per declaration in `html`. Only the HTML belongs on a page. Default `preview` gives disabled unnamed controls, no form element and no action. Use it for fixtures and drafts. Explicit `release` generates a same-site POST fragment as text for offline comparison. Do not mount it on a live site. Never pass the mode from site code. Neither mode sends anything.

The generated build contains just this plugin's referenced visitor actions and exact form schemas. It carries no staff grants, provider selection, service credentials or endpoints. Any optional `email.transactional` request stays in the pinned package. A stage handles provider registration and owner approval separately after an eligible stored event. No alert is required for intake.

Presentation is SHA-256 of canonical UTF-8 JSON of `{ labels, privacy }` using the unescaped ordered labels. The form digest also binds the ordered field IDs, types, required flags and target operation digest. Rebuild and review after a change. On any error stop and correct the declaration or restore the exact package. Never patch the approved bytes or guess a replacement action.

## Evidence and limits

On Node 24.22.1 the five checks passed. Separately, the validator at `1db2afb` accepted all Forms files from `f9c17ef` as version 1.0.4. Using the example labels, privacy lines and field order with all fields required, compiler 1.0.0 and SHA-256 of `draw` as drawing digest, preview and release produced the same private build digest `f8bed6229c91323c2e5f08de43ac6892298a7df48d634ded7e56c2e3feaa8763`. The examples were read as data. No package or site code ran.

Still required before activation are source diagnostics, integration with the full build and renderer, browser and accessibility checks, page policy and base URL controls, recovery and independent review. The host must check the exact form ID **and** digest against a sealed current or eligible retained build during the proposed seven-day grace period. Apply current policy, reject undeclared answers, validate required values and types again and preserve retry identity. Never infer permission from markup. Old pages must not be interpreted against the latest schema.
