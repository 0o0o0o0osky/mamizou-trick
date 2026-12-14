import { $, app } from './state.js'
import { failedImages, star, svg } from './icons.js'

export const reduced = matchMedia('(prefers-reduced-motion: reduce)')

// Bake the texture once, before the first frame. Subsequent theme switches reuse the pixels.
function hellBarVortex(canvas, ctx) {
  const size = 512, half = size / 2
  canvas.width = canvas.height = size
  ctx.save()
  ctx.translate(half,half)
  // Local swirls bend the whole brush, including its loose bristles.
  const eddies = [[-116,-72,53,-2.7],[55,-175,72,2.2],[154,19,60,-2.4],
    [124,154,48,2.9],[-42,121,56,-2.5],[-183,66,66,2.4]]
  const washes = [
    [-.53,.48,'#040105',.94], [-.43,.37,'#2a0319',.94],
    [-.41,-.34,'#7d063e',.66], [-.26,.16,'#7d063e',.98],
    [-.24,-.11,'#e3166f',.86], [-.19,-.153,'#ff6bb5',.88],
    [-.09,.035,'#2a0319',.88], [.026,.11,'#e3166f',.58],
    [.16,.31,'#040105',.96], [.32,.355,'#e3166f',.56],
  ]
  let seed = 361
  function jitter() {
    seed = Math.imul(seed,1664525) + 1013904223 | 0
    return (seed >>> 0) / 4294967296
  }
  const steps = 100
  for (const phase of [0,.94,2.19,3.02,4.18,5.44]) {
    const spine = Array.from({length:steps+1},(_,i) => {
      const t = i/steps
      const r = 47 + 226*t
      const a = phase - 3.3*t + .21*Math.sin(8*t+phase) + .067*Math.sin(21*t-2*phase)
      const spread = .87 + .23*Math.sin(13*t+phase) + .09*Math.cos(31*t+phase)
      return {r,a,spread}
    })
    function edge(i, offset, rag) {
      const {r,a,spread} = spine[i]
      const angle = a + spread*offset + rag*(jitter()-.5)
      let x = r*Math.cos(angle), y = r*Math.sin(angle)
      for (const [cx,cy,radius,twist] of eddies) {
        const dx = x-cx, dy = y-cy
        const f = 1-(dx*dx+dy*dy)/(radius*radius)
        if (f <= 0) continue
        const theta = f*f*twist
        x = cx + dx*Math.cos(theta)-dy*Math.sin(theta)
        y = cy + dy*Math.cos(theta)+dx*Math.sin(theta)
      }
      ctx.lineTo(x,y)
    }
    function brush(left,right,color,alpha,from=0,to=steps,rag=.011) {
      ctx.beginPath()
      for (let i=from; i<=to; i++) edge(i,left,rag)
      for (let i=to; i>=from; i--) {
        const pressure = Math.sin(Math.PI*(i-from)/(to-from))
        edge(i,from ? left+(right-left)*pressure : right,rag)
      }
      ctx.fillStyle = color
      ctx.globalAlpha = alpha
      ctx.fill()
    }
    for (const paint of washes) brush(...paint)
    for (let i=0; i<68; i++) {
      const from = 3 + Math.floor(jitter()*80)
      const start = (i%2 ? -.21 : .24) + (jitter()-.5)*.43
      const pigment = ['#040105','#2a0319','#ff6bb5','#e3166f'][i%4]
      brush(start,start+.004+.032*jitter(),pigment,.27+.57*jitter(),
        from,Math.min(steps,from+4+Math.floor(31*jitter())),.019)
    }
  }
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'destination-in'
  const fade = ctx.createRadialGradient(0,0,0,0,0,half)
  fade.addColorStop(.26,'#0000')
  fade.addColorStop(.32,'#0005')
  fade.addColorStop(.43,'#000')
  fade.addColorStop(.95,'#000')
  fade.addColorStop(1,'#0000')
  ctx.fillStyle = fade
  ctx.fillRect(-half,-half,size,size)
  ctx.restore()
}

export function leaves() {
  const canvas = $('leaves')
  const texture = $('vortex')
  const kind = app.skin.particles ?? (app.minimal ? 'none' : 'vortex')
  const url = app.skin.assets?.vortex
  texture.hidden = kind !== 'vortex' || !url || failedImages.has(url)
  if (texture.hidden) texture.removeAttribute('src')
  else texture.src = url
  canvas.hidden = kind !== 'vortex' || !texture.hidden
  $('motes').replaceChildren()
  $('motes').hidden = kind !== 'leaves' || reduced.matches
  if (!canvas.hidden) {
    if (canvas.width !== 512) hellBarVortex(canvas,canvas.getContext('2d'))
    return
  }
  if ($('motes').hidden) return
  const maple = `<path fill="currentColor" d="M1 10L-1 4-8 6-5 2-11-4-4-2-6-8-2-5 0-11 2-4 6-7 4-1 11-4 6 2 8 4 1 4Z"/>
    <path fill="#85200c" d="M0 4L-2-5 0-1 5-5 1 1 7-2 0 4-7-2Z"/>
    <path fill="#ffbe60" d="M0-10L1-6 0 2ZM2 2L9-3 5 1Z"/>`
  const ginkgo = `<path fill="currentColor" d="M2 10L-1 2Q-10 0-10-6L-6-9-5-7-3-10 0-4Q2-10 7-9L8-6 10-7Q10 1 0 2Z"/>
    <path fill="#bc4b19" d="M0 2L-8-6-1-1-3-7 0 0 7-7Z"/>`
  $('motes').innerHTML = Array.from({length:22},(_,i) => {
    const kind = i%3
    const path = kind === 2 ? star(0,0,7) : kind ? ginkgo : maple
    return `<i class="${['maple','ginkgo','ember'][kind]}" style="left:${Math.random()*100}%;animation-duration:${12+Math.random()*16}s;animation-delay:-${30*Math.random()}s">${svg(path,'-12 -12 24 24')}</i>`
  }).join('')
}
