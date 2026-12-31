// A piece of code in a guide, with its language, its colours and a button that copies it. The colours are worked out here, so the browser gets no script for them.
import type { ReactNode } from 'react'

const NAMES: Record<string, string> = { tsx: 'React', ts: 'TypeScript', js: 'JavaScript', json: 'JSON', sh: 'Terminal', css: 'CSS', html: 'HTML', yaml: 'YAML', yml: 'YAML', sql: 'SQL', caddyfile: 'Caddyfile' }
const WORDS = String.raw`\b(?:import|from|export|default|const|let|function|return|if|else|for|of|in|while|new|await|async|type|interface|extends|try|catch|finally|throw|true|false|null|undefined|as|satisfies|typeof)\b`
const STRING = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`
/** What each kind of thing looks like, in the order to try them. Anything else is plain. */
const KINDS: Record<string, [string, string][]> = {
  script: [['note', String.raw`(?<![:\w])\/\/.*|\/\*[\s\S]*?\*\/`], ['text', STRING + '|`(?:\\\\.|[^`\\\\])*`'], ['tag', String.raw`(?<=<\/?)[A-Za-z][\w.]*`], ['word', WORDS], ['number', String.raw`\b\d[\d_.]*\b`]],
  sh: [['note', String.raw`(?<=^|\s)#.*`], ['text', STRING], ['word', String.raw`(?<=^|\n|&& |\| )(?:[A-Z_]+=\S+ )*[a-z][\w.-]*`], ['number', String.raw`(?<=\s)--?[a-zA-Z][\w-]*`]],
  json: [['tag', String.raw`"(?:\\.|[^"\\\n])*"(?=\s*:)`], ['text', STRING], ['word', String.raw`\b(?:true|false|null)\b`], ['number', String.raw`\b\d[\d.]*\b`]],
}
const kindsOf = (language: string) => (language === 'sh' || language === 'json' ? KINDS[language]! : ['tsx', 'ts', 'js', 'jsx'].includes(language) ? KINDS.script! : undefined)

export function coloured(code: string, language: string): ReactNode {
  const kinds = kindsOf(language)
  if (!kinds) return code
  const out: ReactNode[] = []
  let at = 0
  for (const found of code.matchAll(new RegExp(kinds.map(([name, look]) => `(?<${name}>${look})`).join('|'), 'g'))) {
    if (found.index > at) out.push(code.slice(at, found.index))
    out.push(<span key={found.index} className={Object.keys(found.groups!).find((name) => found.groups![name] !== undefined)}>{found[0]}</span>)
    at = found.index + found[0].length
  }
  return [...out, code.slice(at)]
}

/** The button only shows once the script that makes it work is there. */
export const Code = ({ language, children }: { language: string; children: string }) => (
  <div className="code">
    <div><span>{NAMES[language.toLowerCase()] ?? (language || 'Text')}</span><button type="button" data-copy hidden>Copy</button></div>
    <pre tabIndex={0}><code>{coloured(children, language.toLowerCase())}</code></pre>
  </div>
)
