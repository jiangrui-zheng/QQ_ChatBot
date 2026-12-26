// Match a full form name before the shorter name embedded in it.
const afterflare=/(?:流[萤螢](?:的)?[\s·•・.‑-]*(?:末光|sp\b)|\bsp\s*(?:版的?|的)?\s*流[萤螢]|末光(?:版的?|的)?\s*流[萤螢]|末光|(?:\bfirefly[\s·•・.‑-]*)?\bafterflare\b)/iu
const original=/流[萤螢]|小[萤螢](?!火[虫蟲])|[萤螢][宝寶]|\bfirefly\b/iu
const names=new RegExp('('+afterflare.source+')|'+original.source,'giu')
const address=/^(?:[，,。！!？?、~～\s]|$|你|在|来|帮|怎么看)/u

export function addressedByName(text) {
  const first=text.matchAll(names).next().value
  return first?.index===0 && address.test(text.slice(first[0].length))
}

export function drawingForms(text) {
  const forms=new Set()
  for(const match of text.matchAll(names)){
    const before=text.slice(0,match.index).trimEnd()
    if(/(?:不要|不想|不许|不画|别|禁止|去掉|排除|没有|不含)(?:再)?(?:加上?|画|出现|带上?|有|包含|让|的)?$/u.test(before))continue
    if(match[0]==='末光' && /(?:周|一抹|一缕|(?:落日|日落|夕阳|黄昏|暮色)的?)$/u.test(before))continue
    if(match[0]==='firefly' && /\b(?:an?|the|one)$/i.test(before))continue
    forms.add(match[1]?'afterflare':'original')
  }
  return forms
}
