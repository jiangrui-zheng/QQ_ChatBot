import {qqURL} from './media.mjs'

// Store only short-lived QQ attachment pointers. No download on ordinary group
// traffic. An explicit quote never falls back to an unrelated recent picture.
const lifetime=60000
export function references(){
  const recent=new Set()
  function remove(row){
    clearTimeout(row.timer)
    recent.delete(row)
  }
  function remember(m,r,at){
    if(!m.attachedImage || !r.images)return
    if(recent.size>=512)remove(recent.values().next().value)
    const row={scope:m.scope,uid:m.uid,mid:m.mid,idx:m.idx,version:r.version,at,
      url:qqURL(m.image)}
    row.timer=setTimeout(()=>remove(row),lifetime)
    row.timer.unref()
    recent.add(row)
  }

  // undefined -> text generation; null -> a reference was required but is missing.
  function resolve(m,r,at,edit){
    if(m.image || m.attachedImage)return qqURL(m.image)??null
    const quoted=Boolean(m.ref || m.unresolvedQuote || m.quote)
    if(!quoted && !edit)return undefined
    let match
    for(const row of recent){
      if(row.scope!==m.scope || row.version!==r.version || row.at>at || at-row.at>=lifetime)continue
      if(quoted ? !m.ref || (row.idx!==m.ref && row.mid!==m.ref) : row.uid!==m.uid)continue
      if(!match || match.at<=row.at)match=row
    }
    if(match)return match.url??null
    return edit || m.hasImage ? null : undefined
  }
  return {remember,resolve}
}
