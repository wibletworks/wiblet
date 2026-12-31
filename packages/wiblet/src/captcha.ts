// The captcha that a form can have, from Cloudflare Turnstile. It’s a check that a person is sending it, which seldom asks them for anything.
import { createElement as h, type ReactNode } from 'react'
import type { PluginContext, Settings } from './plugins.ts'

export const CLOUDFLARE = 'https://challenges.cloudflare.com/turnstile/v0'
const link = 'https://dash.cloudflare.com/?to=/:account/turnstile'
export const captchaSettings: Settings = {
  TURNSTILE_SITE_KEY: { title: 'Turnstile site key', label: 'the site key of a Turnstile widget from Cloudflare, for the captcha', find: 'For a form’s captcha. In Cloudflare, under Turnstile, add a widget with this website’s address. It has both keys. Visitors’ browsers get this one, so it isn’t a secret.', link, public: true, optional: true, onlyLive: true },
  TURNSTILE_SECRET_KEY: { title: 'Turnstile secret key', label: 'the secret key of the same Turnstile widget, for the captcha', find: 'For a form’s captcha. In Cloudflare, under Turnstile, in the same widget.', link, optional: true, onlyLive: true },
}
type Given = Pick<PluginContext, 'settings'>
/** Both keys, or nothing if either one is missing. */
const keysOf = ({ settings }: Given) => { const [site, secret] = [settings.TURNSTILE_SITE_KEY, settings.TURNSTILE_SECRET_KEY]; return site && secret ? { site, secret } : undefined }

/** Where the check goes in a form. It stays empty until the script at the end of the page fills it, and that's only there if both keys are. */
export const captchaPlace: ReactNode = h('div', { 'data-captcha': true }, h('div'), h('p', { role: 'status', hidden: true }, 'This form checks that a person is sending it, and the check hasn’t loaded. It needs JavaScript, and something from challenges.cloudflare.com. Let both through, then reload the page.'))

/** Draws the check in every form on the page, in the look that the page has right there. Someone may switch that, so it's drawn again then. */
const script = (key: string, api: string) => `(function(){
var all=[].map.call(document.querySelectorAll('[data-captcha]'),function(e){return{at:e.children[0],trouble:e.children[1]}});
if(!all.length)return;
function dark(e){try{
  var x=document.createElement('canvas').getContext('2d',{willReadFrequently:true}),of=getComputedStyle(document.documentElement).colorScheme,up=[];
  x.fillStyle=/dark/.test(of)&&(!/light/.test(of)||matchMedia('(prefers-color-scheme: dark)').matches)?'#000':'#fff';x.fillRect(0,0,1,1);
  for(;e;e=e.parentElement)up.unshift(getComputedStyle(e).backgroundColor);
  up.forEach(function(one){x.fillStyle=one;x.fillRect(0,0,1,1)});
  var c=x.getImageData(0,0,1,1).data;return c[0]*.3+c[1]*.59+c[2]*.11<128;
}catch(_){return false}}
function draw(one){
  one.dark=dark(one.at);
  one.id=turnstile.render(one.at,{sitekey:${JSON.stringify(key).replaceAll('<', '\\u003c')},theme:one.dark?'dark':'light',size:one.at.clientWidth<300?'compact':'flexible'});
}
function look(){setTimeout(function(){all.forEach(function(one){if(one.id!==undefined&&dark(one.at)!==one.dark){turnstile.remove(one.id);draw(one)}})},400)}
window.wibletCaptcha=function(){all.forEach(draw);new MutationObserver(look).observe(document.documentElement,{attributes:true});matchMedia('(prefers-color-scheme: dark)').addEventListener('change',look)};
var s=document.createElement('script');s.src=${JSON.stringify(`${api}/api.js?render=explicit&onload=wibletCaptcha`)};s.async=true;
s.onerror=function(){all.forEach(function(one){one.trouble.hidden=false})};
document.head.append(s)})()`

/** What a check said: it's a person, it isn't or it can't be told, or there's no way to check now. */
type Found = 'person' | 'unproven' | 'unchecked'
type State = 'works' | 'wrong key' | 'away'
const MINUTE = 60_000
/** Stopping this many without letting anyone through may be a wrong site key, which only visitors' browsers find out about. */
const SUSPICIOUS = 5

export function openCaptcha(api = CLOUDFLARE) {
  async function ask(secret: string, token: string, patience: number): Promise<{ person: boolean; codes: string[] } | undefined> {
    try {
      const response = await fetch(`${api}/siteverify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ secret, response: token }), signal: AbortSignal.timeout(patience) })
      const { success, 'error-codes': codes = [] } = await response.json() as { success?: unknown; 'error-codes'?: string[] }
      return typeof success === 'boolean' ? { person: success, codes } : undefined
    } catch { return undefined }
  }
  const stateFrom = (answer: Awaited<ReturnType<typeof ask>>): State => (!answer || answer.codes.includes('internal-error') ? 'away' : answer.codes.some((code) => /input-secret$/.test(code)) ? 'wrong key' : 'works')
  let last: { secret: string; at: number; state: Promise<State> } | undefined
  /** Whether Cloudflare answers and knows the key, which it says about something that nobody sent too. It's asked once a minute at most. */
  function state(secret: string) {
    if (last?.secret !== secret || Date.now() - last.at > MINUTE) last = { secret, at: Date.now(), state: ask(secret, 'nobody-sent-this', 3000).then(stateFrom) }
    return last.state
  }
  /** How it went since the website started, or since the keys changed. */
  let went = { keys: '', through: 0, stopped: 0 }
  const count = ({ site, secret }: { site: string; secret: string }, what: 'through' | 'stopped') => { const keys = `${site} ${secret}`; if (went.keys !== keys) went = { keys, through: 0, stopped: 0 }; went[what]++ }

  return {
    /** Goes at the end of a page with such a form. */
    end(context: Given): ReactNode {
      const keys = keysOf(context)
      return keys && [
        h('style', { key: 1 }, '[data-captcha]{min-height:65px;margin-block:1em}'),
        h('noscript', { key: 2 }, h('style', null, '[data-captcha]>p[hidden]{display:block!important}')),
        h('script', { key: 3, dangerouslySetInnerHTML: { __html: script(keys.site, api) } }),
      ]
    },
    /**
     * Whether a person sent this. Only Cloudflare can say so, and it says it once for each token. Someone who sends nothing, or makes it up, can't change what happens:
     * only a missing key, a wrong one, or Cloudflare being away lets an answer through without it, because a real message matters more than some spam.
     */
    async check(context: Given, token: unknown): Promise<Found> {
      const keys = keysOf(context)
      if (!keys) return 'unchecked'
      const given = typeof token === 'string' && token && token.length <= 2048 ? token : undefined
      const answer = given && await ask(keys.secret, given, 5000)
      if (answer && answer.person) { count(keys, 'through'); return 'person' }
      if (given && !answer) return 'unchecked'
      // Without a token, or with a fault on Cloudflare's side, asking about nothing in particular says whether it works.
      const now = answer && stateFrom(answer) !== 'away' ? stateFrom(answer) : await state(keys.secret)
      if (now !== 'works') return 'unchecked'
      count(keys, 'stopped')
      return 'unproven'
    },
    /** What's wrong with it, for the admin. */
    async trouble(context: Given): Promise<{ why: string; /** It works, as far as anyone can tell, and nobody has got through yet. */ untried?: true; keys: boolean } | undefined> {
      const { settings } = context
      const keys = keysOf(context)
      const without = 'Until then the form works without it.'
      if (!keys) return { why: `${!settings.TURNSTILE_SITE_KEY && !settings.TURNSTILE_SECRET_KEY ? 'Its two keys from Cloudflare aren’t set.' : `The Turnstile ${settings.TURNSTILE_SITE_KEY ? 'secret' : 'site'} key isn’t set.`} ${without}`, keys: true }
      const now = await state(keys.secret)
      if (now === 'wrong key') return { why: `Cloudflare doesn’t know the Turnstile secret key. ${without}`, keys: true }
      if (now === 'away') return { why: 'Cloudflare can’t be reached just now. The form works without it until it can.', keys: false }
      if (went.keys === `${keys.site} ${keys.secret}` && !went.through && went.stopped >= SUSPICIOUS) return { why: `It stopped ${went.stopped} tries since the website last started. They may all have been machines. If someone says that they can’t send it, check that both keys are from the same widget, and that the widget has this website’s address.`, untried: true, keys: true }
      return undefined
    },
  }
}
