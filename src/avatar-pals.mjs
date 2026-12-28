// All coordinates are local to a 288 × 256 canvas. The portraits are the
// same sanitized, round badge fragments as the other avatar animations.
const mint='#9ee3d3', peach='#ffc2a2', cream='#fff9ed'

function heart(x,y,size,tilt=0){
  return `<g transform="translate(${x} ${y}) rotate(${tilt}) scale(${size/20})">
    <path fill="#ff7995" stroke-width="3.5" d="M0 18C-38 -6 -12 -27 0 -12C13 -27 37 -6 0 18Z"/>
    <path fill="none" stroke="white" stroke-width="3.5" d="M-12 -5Q-12 -10 -9 -10"/>
  </g>`
}

function pet(photo,x,y,r,angle,color,badge,ears){
  const cat=ears==='cat'
  const outline=cat?'M-45 -13Q-54 -58 -45 -56Q-33 -54 -15 -39':
    'M-48 -13C-74 -40 -30 -67 -21 -39'
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${r/50})" fill="${color}">
    ${[1,-1].map(d=>`<g transform="scale(${d} 1)">
      <path d="${outline}"/>
      <path d="${cat?'M-41 -33L-43 -47L-32 -41Z':'M-48 -28Q-49 -44 -35 -39Z'}" fill="#ff9284" stroke="none"/>
    </g>`).join('')}
  </g>`+badge(photo,x,y,r,angle)
}

function nuzzle(target,actor,i,{badge,shadow,star}){
  const lean=[0,.25,.75,1,1,1,1,1,.8,.3][i]
  const rub=[0,0,-2,-8,3,10,-2,-9,-4,0][i]
  const side=(d,photo,color)=>{
    const x=144+d*(77-23*lean), y=151-6*lean+d*rub
    const body=144+d*(74-12*lean)
    return shadow(body,223,48)+`<g transform="translate(${body} 201) scale(${d} 1)" fill="${color}">
      <path d="M26 3Q50 6 51 -11C52 -27 70 -23 66 -5Q62 21 31 15Z"/>
      <ellipse rx="39" ry="23"/>
      <ellipse cx="-20" cy="13" rx="13" ry="10" fill="${cream}"/>
      <ellipse cx="20" cy="13" rx="13" ry="10" fill="${cream}"/>
    </g>`+pet(photo,x,y,50,-d*(2+lean*13)+rub*.8,color,badge,'cat')
  }
  return side(-1,actor,mint)+side(1,target,peach)+
    heart(144,76-26*lean,12+11*lean,rub)+
    star(40,48+rub*.5,6+5*lean,22)+star(248,48-rub*.5,8+4*lean,-13)
}

function hug(target,actor,i,{badge,shadow,star}){
  const squeeze=[0,.1,.45,.9,1,.95,1,.95,.6,.2][i]
  const bounce=[0,0,0,3,9,4,0,3,1,0][i]
  const side=(d,photo,color)=>{
    const x=144+d*(71-23*squeeze)
    return shadow(x,220,50)+`<g fill="${color}">
      <rect x="${x-44}" y="135" width="88" height="83" rx="35"/>
      <ellipse cx="${x}" cy="190" rx="25" ry="20" fill="${cream}"/>
      <ellipse cx="${x+22*d}" cy="211" rx="19" ry="14"/>
    </g>`+pet(photo,x,117+bounce,45,-d*11*squeeze,color,badge,'bear')
  }
  const wrap=(d,color)=>{
    const reach=42+120*squeeze, y=166+20*squeeze+d*16*squeeze
    const curve=`M30 164Q25 207 ${reach} ${y}`
    return `<g transform="translate(${144-144*d}) scale(${d} 1)" fill="none">
      <path d="${curve}" stroke-width="34"/>
      <path d="${curve}" stroke="${color}" stroke-width="25"/>
      <g transform="translate(${reach} ${y}) rotate(-12)" fill="${cream}">
        <path d="M-9 12Q-1 22 10 15Q26 15 21 2Q26 -12 10 -13Q-6 -24 -14 -6"/>
        <path d="M11 -12L10 -7M20 1H14" stroke-width="3"/>
      </g>
    </g>`
  }
  return side(-1,actor,mint)+side(1,target,peach)+wrap(1,mint)+wrap(-1,peach)+
    heart(144,50-18*squeeze,14+11*squeeze,8-16*squeeze)+
    star(29,76,11*squeeze,-13)+star(259,76,11*squeeze,13)
}

function lift(target,actor,i,{badge,shadow,star}){
  // Release at frame 3, land at frame 9. Bend the arms and knees together
  // on contact and preparation, then hold the paws up through the flight.
  const t=Math.max(0,(i-3)/6), air=4*t*(1-t)
  const bend=[7,12,20,0,0,2,4,2,0,0][i]
  const x=144+13*Math.sin(i*Math.PI/5), y=84+bend-36*air
  const arm=(d)=>`<g transform="translate(144 ${bend}) scale(${d} 1)">
    <path fill="${mint}" d="M24 158 Q50 149 35 108 L58 97 Q90 153 43 184Z"/>
    <g transform="translate(44 105) rotate(32)" fill="${cream}">
      <path d="M-13 9C-33 -10 -11 -24 -6 -15Q1 -29 10 -16Q26 -19 21 1Q16 18 -2 14Z"/>
      <path d="M-6 -14L-6 -9 M10 -15L9 -10" stroke-width="3"/>
    </g>
  </g>`
  return shadow(144,234,53)+arm(1)+arm(-1)+
    `<g fill="${mint}">
      <ellipse cx="144" cy="209" rx="42" ry="25"/>
      <ellipse cx="120" cy="227" rx="17" ry="11"/>
      <ellipse cx="168" cy="227" rx="17" ry="11"/>
    </g>`+pet(actor,144,170+bend,40,(x-144)*.4,mint,badge,'bear')+
    pet(target,x,y,34,(x-144)*1.4,peach,badge,'cat')+
    star(x-76,y-8,7+air*9,-20)+star(x+76,y-8,7+air*9,25,'#ff8692')+
    star(47,163-45*air,10*air,20,'#ff8692')+star(241,163-45*air,10*air,-20)
}

export function pals(effect,target,actor,i,{badge,shadow,star,ink}){
  const render={nuzzle,hug,lift}
  if(!Object.hasOwn(render,effect) || !Number.isInteger(i) || i<0 || i>=10)
    throw new RangeError('unknown avatar pose')
  return `<g stroke="${ink}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">
    ${render[effect](target,actor,i,{badge,shadow:(...args)=>'<g stroke="none">'+shadow(...args)+'</g>',star})}
  </g>`
}
