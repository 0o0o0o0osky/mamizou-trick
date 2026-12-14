// node scripts/generate_geidontei_fixes.ts
// All coordinates are native sprite pixels. No resampling at export.
import { readFileSync, writeFileSync } from 'node:fs'
import { decodePng, encodePng } from './cut_skin_pngs.ts'

const skin = new URL('../web/astra/skins/geidontei/', import.meta.url)
const cup = decodePng(readFileSync(new URL('cup-full.png', skin)))
type Point = [number, number]
const white = 0xffffff

class Tile {
  size: number
  data: Buffer
  constructor(size = 64) {
    this.size = size
    this.data = Buffer.alloc(size * size * 4)
  }
  dot(x: number, y: number, rgb: number) {
    if (Math.min(x,y) < 0 || Math.max(x,y) >= this.size || rgb == null) throw Error([x,y,rgb].join(','))
    this.data.writeUInt32BE(rgb*256+255, 4*(y*this.size+x))
  }
  stamp(x: number, y: number, colors: Record<string,number>, pattern: string) {
    pattern.trim().split(/\s+/).forEach((row,j) => [...row].forEach((c,i) => {
      if (c !== '.') this.dot(x+i,y+j,colors[c])
    }))
  }
  line(rgb: number, ...points: Point[]) {
    for (let i=1; i<points.length; i++) {
      const [x,y] = points[i-1], dx = points[i][0]-x, dy = points[i][1]-y
      const n = Math.max(Math.abs(dx), Math.abs(dy), 1)
      for (let j=0; j<=n; j++) this.dot(Math.round(x+dx*j/n), Math.round(y+dy*j/n), rgb)
    }
  }
  poly(rgb: number, ...points: Point[]) {
    const ys = points.map(p => p[1])
    for (let y=Math.min(...ys); y<=Math.max(...ys); y++) {
      const xs: number[] = []
      points.forEach(([x1,y1],i) => {
        const [x2,y2] = points[(i+1)%points.length]
        if ((y1>y) !== (y2>y)) xs.push(x1 + (x2-x1)*(y-y1)/(y2-y1))
      })
      xs.sort((a,b) => a-b)
      for (let i=0; i<xs.length; i+=2)
        for (let x=Math.ceil(xs[i]); x<=xs[i+1]; x++) this.dot(x,y,rgb)
    }
    this.line(rgb,...points,points[0])
  }
  save(name: string) {
    writeFileSync(new URL(name+'.png',skin),encodePng({width:this.size,height:this.size,data:this.data}))
  }
}

function oracle(open: boolean) {
  const t = new Tile(32)
  const shades = open
    ? [0x30050c,0x420608,0x700c10,0x94101b,0xb81d24,0xda2c35,0xed4346]
    : [0x1d0824,0x271339,0x3b0e45,0x53165f,0x6e227a,0x802888,0x8a3496]
  // Offset the light on the two domes, keeping their silhouettes identical.
  for (let y=1; y<31; y++) for (let x=1; x<31; x++) {
    const r = Math.hypot(x-15.5,y-15.5)
    if (r>15) continue
    const d = Math.hypot(x-(open?10:18),y-10)
    const tone = r>14 ? 0 : d<6 ? 6 : d<10 ? 5 : d<13 ? 4 : d<16 ? 3 : d<18 ? 2 : 1
    t.dot(x,y,shades[tone])
    if (r>12.9 && r<=14 && y>19) t.dot(x,y,open?0x94101b:0x463465)
  }
  if (open) {
    t.stamp(5,4,{p:0xf5a3a7,w:white,h:0xff797b},`
      .....hppph
      ...hpwwp
      ..hpwwp
      .hpwwp
      .pwp
      hpp
      ph`)
    // A heavy upper lid occludes the top of the iris. Leave red above and below.
    t.stamp(4,11,{
      a:0x94101b,b:0x700c10,k:0x35040b,i:0x14030a,r:0x580711,
      c:0x9a1423,p:0xf5a3a7,s:0xffe6df,w:white,h:0xf56365
    },`
      .......aaaaaaaaaa
      ....aabbkkkkkkkkbba
      ..abkkiiiiiiiiiiiikkba
      .bkkppkiiiiiiiikppkkb
      ..bkpssriwwiiiirsspkb
      ...bkssriiiiirrssskb
      ....bkpriiiiirsspkb
      .....abpcrrrrcspba
      ......abppccpppba
      ........hpppphh
      ..........hh`)
  } else {
    t.line(0x9554a0,[5,9],[8,6],[12,4],[16,3],[19,3])
    t.stamp(18,8,{s:0x9d45a4,h:0xb96bc4,l:0xd68dd1},'.shhs. shhhhs shllhs shhhhs .shhs.')
    // Discrete half-widths give the two sides exactly the same curvature.
    const lid = [20,20,20,20,19,19,18,18,17,16,15,14,13,12]
    lid.forEach((y,i) => {
      for (const x of [15-i,16+i]) {
        t.dot(x,y-1,0x44104d)
        t.dot(x,y,0x1d0824)
        t.dot(x,y+1,i<10 ? 0x9f4c9f : 0x6e227a)
      }
    })
  }
  t.save(open?'oracle-open':'oracle-closed')
}

// Nearest-neighbour sample from the actual table sprite. In the broken version
// each half pivots independently about the cut through the sake surface.
function saucer(t: Tile, broken: boolean) {
  for (const side of broken ? [-1,1] : [0]) {
    const angle = -side*.29, c = Math.cos(angle), s = Math.sin(angle)
    for (let y=0; y<64; y++) for (let x=0; x<64; x++) {
      const dx = x-31.5-side*5, dy = y-42
      const u = c*dx+s*dy, v = c*dy-s*dx
      const cut = side*(u+v*.22+[0,1,2,1,0,-1,-1,0][Math.floor(v+64)%8])
      if (cut<0) continue
      const i = Math.floor(cup.width*(.5+u/48)), j = Math.floor(cup.height*(.47+v/42))
      if (i<0 || i>=cup.width || j<0 || j>=cup.height) continue
      const rgba = cup.data.readUInt32BE(4*(j*cup.width+i))
      if (rgba%256===255) t.dot(x,y,side && cut<1.4 ? (v<6?0xffe687:0xff7850) : rgba>>>8)
    }
  }
}

function inspect() {
  const t = new Tile()
  saucer(t,false)
  const k=0x1b2838, a=0xe8f6ff, b=0xb8dcf5, c=0x7eb0d9, d=0x4b82b3
  // Reflected cyan light and two thin wave fronts on the amber surface.
  for (const [rx,ry] of [[15,4.5],[8,2]]) {
    for (let x=-rx; x<=rx; x++) {
      const y = Math.round(ry*Math.sqrt(1-(x/rx)**2))
      t.dot(32+x,43+y,0x5fcddc)
      t.dot(32+x,42+y,0xdcffff)
      t.dot(32+x,42-y,0x98f5ff)
    }
  }
  t.line(k,[38,4],[32,16])
  for (const [x,y] of [[38,5],[36,8],[34,11],[32,14]])
    t.stamp(x-1,y-1,{k,h:0x909faf,m:0x3a4655},'.kk khk kmm .k.')
  t.poly(k,[32,15],[43,23],[32,40],[21,23])
  t.poly(b,[32,16],[42,23],[32,38],[22,23])
  t.poly(white,[23,23],[31,17],[28,24])
  t.poly(a,[28,24],[32,17],[36,24])
  t.poly(c,[33,17],[41,23],[37,24])
  t.poly(d,[42,23],[32,38],[36,25])
  t.poly(c,[22,23],[28,24],[32,38])
  t.poly(b,[28,25],[36,25],[32,37])
  t.poly(a,[29,25],[32,25],[32,36])
  t.line(d,[32,18],[28,24],[32,37])
  t.line(k,[33,18],[37,24],[34,30])
  t.line(white,[23,23],[28,24],[36,24],[41,23])
  t.poly(c,[36,25],[33,34],[33,28])
  t.line(d,[23,23],[28,24],[32,23],[37,24],[42,23])
  t.line(white,[29,25],[31,32])
  t.line(white,[30,21],[32,19],[34,22])
  t.line(c,[25,22],[29,19])
  t.stamp(27,12,{k,o:0x955a23,g:0xe2a543,y:0xffdf7b,w:0xfff9df},`
    ....kkk
    ...kygok
    ...kgkok
    ..kyyyggk
    .kywwyggok
    .kggggoook
    ..kkk.kkk`)
  for (const [x,y] of [[17,20],[45,30],[20,40],[43,43]]) {
    t.stamp(x-1,y-2,{w:white,h:0x9bf6ff},'.h. .w. hwh .w. .h.')
  }
  t.dot(15,31,a)
  t.dot(48,18,a)
  t.save('cards/INSPECT')
}

function breakCup() {
  const t = new Tile()
  const maroon=0x7a051a, red=0xd90b2c, rose=0xff2a6d, pink=0xff7eb6
  const orange=0xf68919, gold=0xffc039, light=0xfff49a
  // Two curling sheets of sake, behind the fractured rim.
  t.poly(orange,[31,43],[16,33],[14,27],[10,24],[15,25],[21,32],[20,26],[23,29])
  t.poly(gold,[29,40],[18,32],[15,26],[22,34],[22,30])
  t.line(light,[13,25],[16,27],[19,32],[25,36])
  t.poly(orange,[32,44],[44,32],[50,30],[55,26],[53,32],[44,35],[51,35])
  t.line(light,[35,42],[45,33],[51,31],[54,28])
  saucer(t,true)
  // A forked wake running parallel to the piercing white core.
  t.poly(maroon,[16,53],[36,22],[47,9],[43,18],[59,4],[55,15],[60,12],[51,26],[42,29])
  t.poly(red,[16,53],[41,15],[38,23],[51,9],[47,17],[59,4],[54,18],[59,14],[50,25],[39,31])
  t.poly(rose,[14,55],[43,19],[42,23],[58,6],[53,18],[56,17],[42,29])
  t.poly(pink,[12,57],[46,17],[56,9],[49,20],[54,17],[42,30])
  t.poly(white,[9,60],[45,20],[57,7],[49,19])
  t.line(rose,[29,26],[47,4])
  t.line(pink,[47,27],[60,18])
  t.line(red,[26,26],[35,14])
  t.line(pink,[12,51],[20,42])
  // Radial impact, with a long thin exit streak through the gap.
  t.poly(rose,[28,40],[19,24],[30,35],[32,24],[34,37],[50,40],[35,43],[41,54],[31,46],[27,58],[26,44],[13,47],[23,41],[14,35])
  t.poly(pink,[29,39],[23,31],[31,37],[34,31],[34,39],[45,40],[33,42],[37,49],[30,44],[27,52],[27,43],[17,45],[26,40],[20,37])
  t.poly(white,[28,39],[23,30],[30,37],[32,29],[33,39],[47,40],[33,41],[38,49],[30,43],[27,54],[27,42],[15,45],[27,40],[20,37])
  t.line(white,[56,9],[28,40],[9,60])
  t.line(pink,[12,58],[24,46])
  for (const [x,y] of [[5,27],[13,16],[20,20],[49,27],[56,32],[47,53],[33,54],[16,50]]) {
    t.stamp(x,y,{o:orange,g:gold,y:light},'.o. ygo ggo .g.')
  }
  const lacquer = {k:0x520d19,d:0x9b1b19,r:0xda3322,h:0xff7550}
  t.stamp(5,16,lacquer,'hk.... hrhk.. .rrrdk .drdk. ..dk.. ..k...')
  t.stamp(23,8,lacquer,'..hk .hrk .hrdk .rdk ..dk')
  t.stamp(53,47,lacquer,'...hhk .hrrdk hrrdk. drdk.. dk....')
  t.stamp(36,55,lacquer,'hrhk.. .rrrdk .drdk. ..dk..')
  t.stamp(5,46,lacquer,'..hh .hrd hrdk dk..')
  t.save('cards/BREAK_CUP')
}

function judgment() {
  const t = new Tile()
  const ink=0x262118, edge=0x332e22, bevel=0x968c6b, grain=0xbeb592, wood=0xddd6b8
  const light=0xf6efd5
  // A flat hinoki tablet. The shallow shoulders continue into the bare grip.
  t.poly(edge,[6,5],[24,7],[51,35],[49,42],[58,51],[58,54],[53,59],[50,59],[40,49],[34,50],[8,23])
  t.poly(bevel,[7,6],[23,8],[50,35],[48,43],[57,52],[51,58],[40,48],[34,49],[9,23])
  t.poly(grain,[8,7],[23,9],[49,35],[46,42],[56,52],[52,56],[41,45],[35,47],[10,22])
  t.poly(wood,[8,7],[23,9],[49,35],[45,41],[55,51],[53,53],[42,43],[35,46],[11,21])
  t.line(light,[8,7],[23,9],[49,35],[45,40],[56,51])
  t.line(light,[9,12],[11,21],[35,46],[41,44])
  t.line(grain,[20,12],[27,19])
  t.line(grain,[25,32],[36,43])
  t.line(bevel,[46,47],[53,54])
  t.line(light,[48,46],[54,52])
  // Pixel hint the rotated 罒 and 非 separately on the diagonal grid.
  const stroke = (...p: Point[]) => {
    t.line(ink,...p)
    t.line(ink,...p.map(([x,y]):Point=>[x+1,y]))
  }
  stroke([17,27],[27,17],[31,21],[21,31],[17,27])
  stroke([20,24],[24,28])
  stroke([24,20],[28,24])
  stroke([26,29],[34,37],[35,40])
  stroke([29,26],[38,35])
  for (const i of [0,3,6]) {
    stroke([24+i,34+i],[28+i,30+i])
    stroke([30+i,28+i],[34+i,24+i])
  }
  // Sumi diamonds and short bars at the two ends of the inscription.
  stroke([12,15],[15,12],[18,15],[15,18],[12,15])
  t.dot(15,15,ink)
  t.line(ink,[15,23],[23,15])
  stroke([38,42],[43,37])
  t.line(ink,[40,42],[44,38])
  t.dot(43,42,ink)
  const cloud = {g:0xe3a73c,o:0xb46923,y:0xffe69e,l:0xfff3c6,w:white}
  t.stamp(36,8,cloud,`
    ..........gggg
    .........gwwwwg
    ......gggwwllwwg
    .....gwwwwygylwg
    ....gwwlygooylwwggg
    ....gwwygo.gyylwwwwg
    ..gggwwlyggooyyylwwg
    .gwwwwwlyyyyyyyyyygo
    ggyyyyygggggggggoo
    ..ooooo....ggyo
    .........gyyoo
    .......ggoo`)
  t.stamp(9,36,{k:0x861527,r:0xd92024,s:0xff5228,o:0xff9328,y:0xffdc64,w:0xfff7ac},`
    .......r
    .......sr
    ........sr
    ........ssr
    ...r....rosr
    ...rs..rsoor
    ...rsrrsooosr...r
    ...rsrsooyosr..sr
    ..rsossoyyosrrssr
    .rsooooywyosssor
    .rsoyyoywyoooosr
    rsoyyywwyyooyosrk
    rsoyywwwyyyyyosrk
    rsosywwwwyyyoosrk
    .rsoyywwyyyossrk
    ..rssoyyyyoosrk
    ...rrssooossrk
    .....rrrrrrk`)
  t.stamp(12,33,cloud,'.g. gwg .g.')
  t.stamp(53,22,cloud,'.g. gwg .g.')
  t.save('cards/HEAVEN_HELL')
}

// Mirror the alpha mask at the half-pixel centre. The asymmetric light falls
// from the upper left, with a narrow bevel along the two leading edges.
function lifeStar() {
  const t = new Tile(32)
  const ink = 0x6b0c3a, shade = 0x8c104b, rose = 0xff2e88
  const pink = 0xff5ca8, bevel = 0xff94c8, glint = 0xfff0f7
  const half = [1,1,1,2,2,2,3,3,4,4,5,16,15,14,13,11,10,9,8,8,8,9,9,9,10,10,11,11,11]
  for (const [y, width] of half.entries()) {
    const inset = Math.max(0, Math.floor((y - 21) * 1.42))
    for (let x = inset; x < width; x++) {
      t.dot(15-x, y+1, ink)
      t.dot(16+x, y+1, ink)
    }
  }
  t.poly(shade,[15,5],[16,5],[19,12],[28,13],[22,18],[25,27],[16,22],[15,22],[6,27],[9,18],[3,13],[12,12])
  t.poly(rose,[15,6],[16,6],[19,13],[26,13],[21,18],[24,25],[16,21],[15,21],[7,25],[10,18],[5,13],[12,13])
  t.poly(pink,[15,6],[15,17],[8,24],[10,18],[5,13],[12,13])
  t.poly(pink,[16,17],[19,13],[26,13],[21,16])
  t.poly(bevel,[15,6],[15,13],[11,16])
  t.poly(bevel,[5,13],[13,13],[10,16])
  t.line(bevel,[9,22],[13,19],[15,18])
  t.line(bevel,[18,18],[22,23])
  t.line(glint,[15,8],[13,13],[8,13])
  t.line(glint,[12,14],[13,14])
  // Keep the outer contour one pixel wide even where a facet meets the edge.
  for (let y = 1; y < 31; y++) for (let x = 1; x < 31; x++) {
    const alpha = 4 * (32*y+x) + 3
    if (t.data[alpha] && [-128,-4,4,128].some(offset => !t.data[alpha+offset])) t.dot(x,y,ink)
  }
  t.save('zanki')
}

lifeStar()
oracle(true)
oracle(false)
inspect()
breakCup()
judgment()
