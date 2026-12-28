// The front figure springs up from its planted forearms. The other figure
// bends away at the waist, then its head catches up one beat later.
const poses=[
  {
    top:[191,59,-55],bottom:[95,199,-68],
    upright:'M176 76 Q169 110 172 150 M247 215 C265 204 257 177 254 162 Q256 112 223 72',
    arch:'M85 171 C143 171 135 147 173 147 C200 147 190 181 205 195 Q195 212 201 215 C213 221 215 231 198 233 Q154 239 160 220 Q162 214 168 208 M163 232 Q132 243 95 231',
    paw:'M91 218 Q94 247 132 236 Q148 232 142 215'
  },
  {
    top:[201,62,-61],bottom:[104,196,-71],
    upright:'M180 79 Q186 109 212 136 M247 215 C292 194 279 114 233 77',
    arch:'M89 171 C145 158 141 118 181 118 C209 116 227 142 217 169 C211 188 188 197 192 211 C198 218 223 226 201 232 Q176 237 165 230 Q150 219 166 192 M164 229 Q148 237 94 231',
    paw:'M93 215 Q91 249 130 237 Q147 235 147 215'
  },
  {
    top:[215,56,-50],bottom:[95,182,-64],
    upright:'M195 70 Q196 118 180 152 M247 215 C271 193 257 160 263 142 Q272 101 238 67',
    arch:'M86 164 C144 164 147 148 176 151 C207 154 204 178 199 196 Q190 212 197 214 C207 220 216 227 201 232 Q178 236 167 232 Q152 226 164 205 M164 231 Q131 245 90 220',
    paw:'M96 204 Q96 251 130 238 Q147 229 141 205'
  }
]
export const duetFrames=poses.length

function head(photo,x,y,r,angle,reflect){
  // The contour is mirrored for 后撅, but the portrait itself stays readable.
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${(reflect?-r:r)/79} ${r/79})">
    <circle r="79" fill="#fff"/>
    ${photo??'<path d="M-35 -15v16M32 -15v16M-18 20Q0 38 18 20" stroke="#222" stroke-width="7" fill="none"/>'}
    <circle r="79" fill="none" stroke="#222" stroke-width="1"/>
  </g>`
}

export function duet(target,actor,i,mode){
  if(mode==='reverse')[target,actor]=[actor,target]
  const reflect=mode==='behind'
  const {top:[ax,ay,aTilt],bottom:[tx,ty,tTilt],upright,arch,paw}=poses[i]
  const sheet=`<g stroke="#222" stroke-width="4.7" fill="#fff">
    <path d="${upright}"/>
    <path d="M223 188 Q199 218 211 229 Q233 235 268 229 C290 223 276 207 259 209 Q250 211 246 206"/>
    <path d="${arch}"/>
    <path d="${paw}"/>
  </g>
  ${head(target,tx,ty,47,tTilt,reflect)}
  ${head(actor,ax,ay,51,aTilt,reflect)}`
  return reflect?`<g transform="translate(320 0) scale(-1 1)">${sheet}</g>`:sheet
}
