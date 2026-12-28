import {readFileSync} from 'node:fs'
import {checkPersona} from './state.mjs'

// The repository's roleplay book and the editable QQ settings are independent.
// Keep the book intact, including headings, sample dialogue and future additions.
export function loadPersona() {
  const read=path=>readFileSync(new URL(path,import.meta.url),'utf8').trim()
  const roleplay=read('../roleplay.md')
  if(!roleplay)throw new Error('roleplay.md 不能为空')
  const fields=Object.fromEntries(['character','world','examples'].map(k=>[k,read('../persona/'+k+'.md')]))
  return {...checkPersona(fields),roleplay}
}
