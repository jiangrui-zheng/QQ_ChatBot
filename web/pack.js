// Small original, static vector emotes. Rasterized locally on import, no external assets or fonts.
export async function pack(mood){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=512
  const c=canvas.getContext('2d')
  c.scale(2,2)
  c.lineJoin=c.lineCap='round'
  const ink='#383d56', teal='#50d4bf',cream='#fff1de',gold='#ecbf5d'
  const gradient=(y,y2,...colors)=>{
    const g=c.createLinearGradient(0,y,0,y2)
    colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v))
    return g
  }
  const hair=gradient(38,210,'#fffdf7','#ddd9e2','#99e6d9')
  const iris=gradient(128,171,'#312e5b','#755f99','#48d2c7','#c6fff2')
  function paint(obj,color,line=ink,w=3){
    if(color){c.fillStyle=color;c.fill(obj)}
    if(line){c.strokeStyle=line;c.lineWidth=w;c.stroke(obj)}
  }
  function path(d,...args){paint(new Path2D(d),...args)}
  function ellipse(x,y,rx,ry,...args){const p=new Path2D();p.ellipse(x,y,rx,ry,0,0,Math.PI*2);paint(p,...args)}
  function mirror(fn){c.save();c.translate(256,0);c.scale(-1,1);fn();c.restore()}
  function sparkle(x,y,r){
    c.save();c.translate(x,y);c.scale(r/10,r/10)
    path('M0 -15 Q1 -2 11 0 Q1 2 0 15 Q-1 2 -11 0 Q-1 -2 0 -15Z',gold,'#fff',2)
    c.restore()
  }
  const soft=mood==='安慰',proud=mood==='得意'
  ellipse(128,136,107,106,soft?'#e4f2ff':proud?'#fff1be':'#d1fff1','#ffffff',9)
  path('M40 129 Q11 53 89 31 Q104 14 146 24 C211 24 233 74 221 151 Q217 187 236 204 Q219 205 209 198 L213 213 Q180 212 165 202 L85 205 Q60 219 36 214 L43 197 Q24 204 16 198 Q38 178 40 129Z',hair)
  path('M76 195 L128 189 L177 195 Q201 209 202 231 Q132 252 54 231 Q57 210 76 195Z','#35435b')
  path('M90 192 L128 205 L170 192 L150 230 L127 243 L104 228Z','#f8f6e6')
  path('M128 213 Q97 186 81 204 L92 217 L87 228 Q106 234 128 218 Q150 235 169 228 L164 218 L175 204 Q151 190 128 213Z','#319586')
  path('M128 207 L138 217 L128 231 L118 217Z',gold)
  ellipse(128,140,81,64,cream)
  function eye(){
    ellipse(79,168,15,6,'#ffc6c0',null)
    path(soft?'M74 119 Q89 121 98 112':'M72 115 Q88 110 97 114',null,'#8b6d67',2.5)
    if(mood==='开心'){
      path('M68 149 Q83 126 99 146 M69 147 L63 143',null,ink,5)
    }else{
      ellipse(86,148,13,19,iris)
      path('M68 137 Q80 123 99 133 M71 134 L65 129',null,ink,5)
      ellipse(83,137,5,5,'white',null);ellipse(91,155,3,3,'#fff',null)
    }
  }
  eye()
  if(proud){
    ellipse(177,168,15,6,'#ffc6c0',null)
    path('M156 149 Q172 133 188 147 M158 113 Q175 104 184 112',null,ink,4)
  }else mirror(eye)
  if(mood==='开心')path('M112 164 Q128 171 144 164 Q143 185 128 186 Q114 184 112 164Z','#f58a8e')
  else path(proud?'M115 169 Q122 178 130 169 Q139 176 145 166':'M119 172 Q128 180 137 172',null,ink,3)
  path('M41 103 C33 46 96 21 134 31 C181 20 231 70 211 130 L200 154 Q195 123 167 89 Q171 104 182 114 Q148 108 131 77 Q130 106 103 122 L106 97 Q97 119 62 128 Q69 115 72 103 Q56 128 53 159 Q35 134 41 103Z',hair)
  path('M44 109 Q68 146 52 196 L42 188 Q31 195 27 194 Q42 171 33 141Z',hair)
  path('M204 102 Q190 158 203 192 L211 181 Q224 193 230 189 Q215 170 222 133Z',hair)
  path('M43 91 Q77 12 151 33 Q185 36 208 72 L201 78 Q174 50 146 47 Q79 34 49 100Z','#304456')
  path('M57 75 Q84 36 138 39 Q178 41 194 61',null,gold,2)
  path('M70 65 Q58 42 38 43 Q36 69 55 78 Q28 78 25 93 Q51 102 67 82Z',teal)
  path('M61 67 L70 77 L61 88 L51 77Z',gold)
  path('M193 62 L202 80 L193 94 L183 78Z',gold)
  path('M109 33 Q111 17 133 12 L125 25 Q143 12 158 22 L147 32',hair)
  path('M97 72 Q109 60 125 60 M143 63 L154 66',null,'white',5)
  if(soft){
    path('M129 239 C111 224 84 210 99 193 Q113 178 129 196 Q147 178 160 193 C174 210 147 226 129 239Z','#ff8798')
    ellipse(96,219,13,12,cream);ellipse(162,219,13,12,cream)
  }else{sparkle(225,56,13);sparkle(236,82,6)}
  sparkle(18,127,9)
  return canvas.toDataURL('image/png').split(',')[1]
}
