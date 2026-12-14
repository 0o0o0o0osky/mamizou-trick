// Run with node scripts/generate_minimal_pixels.ts. All geometry is in native 32px cells.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { encodePng } from './cut_skin_pngs.ts'

const palette = {
  '0': [0, 0, 0, 0],
  K: [11, 5, 10, 255],
  D: [40, 16, 32, 255],
  M: [110, 33, 73, 255],
  P: [216, 75, 138, 255],
  L: [242, 155, 192, 255],
  W: [251, 227, 238, 255],
} as const
type Ink = keyof typeof palette
const size = 32

class Tile {
  pixels = Array<Ink>(size * size).fill('0')

  dot(x: number, y: number, ink: Ink) {
    if (x < 0 || x >= size || y < 0 || y >= size) throw Error(`Off grid at ${x},${y}`)
    this.pixels[y * size + x] = ink
  }

  box(x: number, y: number, w: number, h: number, ink: Ink) {
    for (let j = y; j < y+h; j++) for (let i = x; i < x+w; i++) this.dot(i, j, ink)
  }

  oval(cx: number, cy: number, rx: number, ry: number, ink: Ink) {
    for (let y = Math.ceil(cy-ry); y <= cy+ry; y++)
      for (let x = Math.ceil(cx-rx); x <= cx+rx; x++)
        if (((x-cx)/rx)**2 + ((y-cy)/ry)**2 <= 1) this.dot(x, y, ink)
  }

  // Hand-placed clusters. Dots leave the underlying layer intact.
  stamp(x: number, y: number, pattern: string, mirror = false) {
    pattern.trim().split(/\s+/).forEach((row, j) => {
      for (const [i, c] of [...row].entries()) {
        if (c === '.') continue
        if (!(c in palette)) throw Error('Unknown colour ' + c)
        this.dot(x+i, y+j, c as Ink)
        if (mirror) this.dot(31-x-i, y+j, c as Ink)
      }
    })
  }

  // Ink each layer before compositing so overlapping objects retain a one-cell keyline.
  over(layer: Tile) {
    layer.pixels.forEach((ink, i) => {
      if (ink !== '0') this.box(i%size-1, Math.floor(i/size)-1, 3, 3, 'K')
    })
    layer.pixels.forEach((ink, i) => {
      if (ink !== '0') this.pixels[i] = ink
    })
  }

  spark(x: number, y: number) {
    this.stamp(x-2, y-3, `
      ..P
      ..L
      .LWL
      PWWWP
      .LWL
      ..L
      ..P`)
  }

  png(width: 256 | 512) {
    const scale = width / size
    const data = Buffer.alloc(width * width * 4)
    this.pixels.forEach((ink, i) => {
      const color = Buffer.from(palette[ink])
      const start = Math.floor(i/size)*scale*width + (i%size)*scale
      for (let j = 0; j < scale; j++)
        data.fill(color, 4*(start+j*width), 4*(start+j*width+scale))
    })
    return encodePng({ width, height: width, data })
  }
}

// One glass profile for the table, the empty state and the two broken halves.
function tumbler(full: boolean) {
  const t = new Tile()
  for (let y = 6; y <= 26; y++) {
    const x = 4 + Math.floor((y-5)/6)
    const w = 32-2*x
    t.box(x, y, w, 1, 'D')
    t.stamp(x, y, 'LP')
    t.stamp(x+w-2, y, 'MP')
    if (full && y >= 12 && y <= 22) {
      t.box(x+2, y, w-4, 1, 'M')
      t.box(x+2, y, w-7, 1, 'P')
      t.stamp(x+3, y, y < 19 ? 'LL' : 'L')
    }
  }
  t.oval(15.5, 6, 11.8, 3.4, 'L')
  t.oval(15.5, 6, 10, 2, 'M')
  t.oval(15.5, 6.5, 8.7, 1.4, 'D')
  t.stamp(5, 4, '....WWWWW ..WW W .....WWWWW')
  if (full) {
    t.oval(15.5, 12, 9.4, 2.2, 'L')
    t.oval(15.5, 12, 8.2, 1.4, 'P')
    t.stamp(8, 11, '..WWWW WL ....LLLLLLL')
    t.stamp(8, 14, 'W W .W .W .L .L')
    t.stamp(18, 17, '...L W ...P .P')
  } else {
    t.stamp(7, 10, '.M..M .M.M ..M .M M ....M ...M ..M .M M')
    t.stamp(19, 16, '...M ..M .M M')
  }
  t.oval(15.5, 26, 8.9, 2.7, 'P')
  t.oval(15.5, 25, 8.7, 2.2, 'L')
  t.oval(15.5, 23, 7.5, 1.8, 'M')
  t.oval(15.5, 22, 6.5, 1.8, full ? 'P' : 'D')
  t.stamp(8, 24, 'W WWW ..WWWW ....LLLLLL')
  t.stamp(19, 24, '...P ..PP .MM')
  t.stamp(5, 8, 'W W W .W .W')
  t.stamp(24, 10, '.L .L L L')
  return t
}

function glass(full: boolean) {
  const t = new Tile()
  t.over(tumbler(full))
  if (full) t.spark(25, 8)
  return t
}

function bottle() {
  const t = new Tile()
  t.stamp(11, 1, `
    .LLLLLLLP
    .PPMLPPPM
    ..MPPPMM
    ..DDDDDD
    LWWLLLLLLP
    WLPPPPPMMP
    .PMDDDDMM
    ..WLDMPL
    ..WLDMPL
    ..LPDMPL`)
  t.stamp(5, 11, `
    .......LPDDDMPL
    .....LWLDDDDDDMPL
    ...LWWMDDDDDDDDDMPL
    ..WLMMPPPPPPPPPPPMML
    .WLPLLLLLLLLLLLLPLPMP
    .WWLPPPPPPPPPPPPPPMMP
    WLPLLLLLLLLLLLLLLPPMMP
    WPLPPPPPPPPPPPPPPPMMMP
    WPLPPPPPPPPPPPPPPPMMMP
    LPLPPPPPPPPPPPPPPPMMMP
    LPPPPPPPPPPPPPPPPPMMMP
    LPPPPPPPPPPPPPPPPPMMMP
    LPLPPPPPPPPPPPPPPPMMMP
    LPWPPPPPPPPPPPPPPMMMMP
    .LLLPPPPPPPPPPPPMMMMP
    .LPMMMMMMMMMMMMMMMMPP
    ..WLLPPPPPPPPPPPPPLL
    ...PWWLLLLLLLLLLLLP
    .....PPPPPPPPPPPP`)
  t.stamp(10, 17, `
    ..DDDDDDDD
    .DKKKKKKKKD
    DKWWKKKKWWKD
    DKKWWKKWWKKD
    DKKKWWWWKKKD
    DKKKKWWKKKKD
    DKKKWWWWKKKD
    DKKWWKKWWKKD
    DKLLKKKKLLKD
    .DKKKKKKKKD
    ..DDDDDDDD`)
  t.spark(8, 14)
  return t
}

function coins() {
  const t = new Tile()
  for (const [x,y] of [[13,24], [12,19], [13,14]]) {
    const coin = new Tile()
    coin.oval(x, y+2, 10.8, 3.2, 'M')
    coin.box(x-10, y, 21, 3, 'P')
    coin.stamp(x-9, y+1, 'WLLMPPLMPPM WLLMPPLMPPM .PLMPP .MMMM')
    coin.oval(x, y, 10.8, 3.2, 'L')
    coin.oval(x, y, 8.5, 2, 'M')
    t.over(coin)
  }
  const face = new Tile()
  face.oval(19, 13, 10.7, 10.7, 'P')
  face.oval(18.5, 12.5, 10.2, 10.2, 'L')
  face.oval(18.5, 12.5, 8.6, 8.6, 'M')
  face.oval(19, 13, 8.2, 8.2, 'P')
  face.stamp(12, 7, `
    D...........D
    DD.........DD
    DDD.DDDDD.DDD
    DDDDDDDDDDDDD
    .DDDDDDDDDDD
    .DWWDDDDDWWD
    .DDWWDDDWWDD
    .DDDWDDDWDDD
    ..DDDDDDDDD
    ...DLDDDLD
    ....DDDDD`)
  face.stamp(9, 3, '.......WWWWW ....WWW ...W ..W .W')
  t.over(face)
  t.spark(7, 7)
  return t
}

function candle() {
  const t = new Tile()
  t.stamp(9, 1, `
    ........P
    .......PP
    ......PLP
    .....PLLP
    ....PLLLPP
    ...PLLWLLP.P
    ...PLLWWLLPP
    ..PLLLWWLLLP
    ..PLLWWWWLLP
    ...PLWWWWLP
    ....PLWWLP
    ......MM
    ......DD
    ...LLLLDLLL
    .LWPPPPDDPPLL
    LWWWLLLLLLLLLP
    WWLWWWWLLLPLLP
    WLPLWWLLLPMPPM
    WPPPLLLPLPMPPM
    WPPPLWLPPMMLPM
    LPPPLWLPPMMLPM
    LPPMLLLPMMMPMM
    LPPMPLPMMMMMMM
    LPPPMMMPPPMMMM
    LPPPPPPPPPMMMM
    LPPPPPPPPPMMMM
    LPPLPPPPPPMMMM`)
  t.stamp(4, 26, `
    ...LL.............LL
    .LWWLLLLLLLLLLLLLLLLLP
    .PMMMMMMMMMMMMMMMMMMMP
    ...PPPLLLLLLLLLLLPPP`)
  t.stamp(5, 6, '.L LWL .L')
  t.stamp(23, 3, 'P .L')
  return t
}

function doubleDrink() {
  const t = new Tile()
  t.stamp(1, 8, `
    ..WWW
    .WLDDLLLL
    .WLDDDDDDLLL
    .LWLDDDDDDDLLW
    .WLWLLLLLLDDDWW
    .WLMPPPPLLLLLLL
    .WLWLLPPPPMMLL
    .WLWPLLLLLPMML
    .WLWPPPPPPLML
    .LLLPPPPPPMML
    .LLLPPPPPPMML
    .LLLPPPPPMML
    ..LPPPPPMML
    ..LPPPPPMML
    ..LPPPPPMML
    .WWLPPPPMML
    .WLLLMMMML
    .LWWPLLLPL
    ....LLLPL
    .......LL`, true)
  t.stamp(9, 2, `
    ......WW
    .L....WW....L
    .WL...LL...LW
    ..WL..PP..LW
    ...P......P
    ......WW
    .....LWWL
    ....PWWWWP
    ......LL`)
  return t
}

function bells() {
  const t = new Tile()
  t.stamp(1, 4, `
    ..........LLL
    .........LWLLP
    .........WLLPP
    ..........WPP
    .........LP
    ........LWP
    .......DDPP
    ......LWWWLL
    .....WWLLLLLP
    ....WWLPPPPPLP
    ....WLPPPPPMMP
    ...WLLPPPPPMMP
    ...WLPPPPPPMMP
    ..WLPPPPPPPMMP
    .WLLPPPPPPPMMP
    .KLLLPPPPPMMMP
    .WKKKLLLPPPMMP
    .PLLLKKKLLLPPP
    ...DPPLLLKKLLL
    .....DDPPLLKKL
    ....WLLPDDDPP
    ....LPPM
    .....PP`, true)
  t.stamp(1, 6, '...L ..W.P .W.P W.P W W', true)
  return t
}

// Lay out the syringe in diagonal coordinates. Alternating parity keeps the
// graduation marks, bore and needle aligned without rotating a bitmap.
function syringe() {
  const t = new Tile()
  for (let y = 1; y < 31; y++) for (let x = 1; x < 31; x++) {
    const u = x-y, v = x+y-30, r = Math.abs(v)
    let ink: Ink = '0'
    if (u >= -20 && u <= -10 && v === 0) ink = 'W'
    if (u >= -12 && u <= -10 && r <= 2) ink = v < 0 ? 'L' : 'P'
    if (u >= -9 && u <= -7 && r <= 4) ink = v < 0 ? 'W' : 'L'
    if (u >= -6 && u <= 10 && r <= 6) {
      ink = v < -4 ? 'W' : v > 4 ? 'L' : v === -4 ? 'L' : v >= 3 ? 'M' : 'P'
      if (u > 6 && r < 5) ink = 'D'
      if (u === 7 && r < 5) ink = 'W'
      if (u === -6 && r <= 3) ink = 'M'
      if ([-3,1,5].includes(u) && v <= (u === 1 ? 1 : -1)) ink = 'K'
    }
    if (u >= 11 && u <= 13 && r <= 9) ink = u === 11 ? 'M' : v > 4 ? 'P' : 'W'
    if (u >= 14 && u <= 20 && r <= 2) ink = v < 0 ? 'W' : 'P'
    if (u >= 21 && u <= 24 && r <= 6) ink = u === 21 ? 'M' : u === 24 ? 'W' : 'L'
    if (ink !== '0') t.dot(x,y,ink)
  }
  t.stamp(3, 27, '.L WLP WPP .P')
  t.spark(7, 10)
  return t
}

function icePick() {
  const t = new Tile()
  t.stamp(3, 17, `
    ......LLLLLLLLLLLLLL
    ....LWLLLLLLDDLLLLLLLP
    ...WLLLDDLLLDDDLLLLLLLP
    ..WLLLLLLDDDDDDDLDLLLLLP
    .WLLLWWLLLDDDLDDDDDLLLLLP
    WWWWWWWWWDDWLWDWWWWWWWWWWL
    WLPLLLLPDDPLLLLDLLLLLLLPLP
    WLPPPPDDPPPPPPPLDDPPPPPPMP
    WPPPPPPDDPPPPPPPPDDPPPPMMP
    LPPPPPPPDPPPLPPPPDPPPPMMMP
    LPLLPPLPPDPPLPPPPPPPLMMMMP
    .LLPPPPPPDPPPPPPPPMMMMMMP
    ..PPPPPPPMMMMMMMMMMMMMMP`)
  t.stamp(2, 12, '..W ...L P .....L', true)
  const pick = new Tile()
  pick.stamp(5, 2, `
    .LLLLLLLLLLLLLLLLLLLL
    WWLPPPPPPWWWWPPPPPPLLP
    WLPPMPMPPWLPPPPMPMPPLP
    LPPPMPMPPWLPPPPMPMPPMM
    .MMMMMMMMWPPPMMMMMMMM
    .........LPPM
    .........DDDD
    .........WLLP
    .........WLPP
    .........WLPP
    .........WLPP
    .........WLPP
    .........WLPP
    .........WLPP
    .........WLPP
    .........WLP
    .........WLP
    ..........W
    ..........W`)
  t.over(pick)
  return t
}

const shot = `
  WWWLLLLLLP
  WDDDDDDDDP
  WLLLLLLLLP
  WPLPPPPPMW
  .WLPPPPMP
  .WLPPPPMP
  .LPPPPPMP
  .LMMMMMMP
  ..WWLLLL`

function inspect() {
  const t = new Tile()
  for (let i = 0; i <= 8; i++) {
    t.oval(19+i, 19+i, 3.1, 3.1, 'M')
    t.oval(19+i, 18+i, 2.3, 2.3, 'P')
    t.dot(20+i, 17+i, 'L')
  }
  t.stamp(19, 19, '....DK ...DKL ..DKL .DKL DKL KL')
  const lens = new Tile()
  lens.oval(12.5, 12.5, 11.2, 11.2, 'P')
  lens.oval(12, 12, 10.8, 10.8, 'L')
  lens.oval(12.5, 12.5, 9.4, 9.4, 'K')
  lens.oval(12.5, 12.5, 8.4, 8.4, 'D')
  lens.stamp(4, 3, '....WWWWW ..WW .W W')
  lens.stamp(8, 9, shot)
  lens.spark(6, 7)
  t.over(lens)
  return t
}

function blessing() {
  const t = new Tile()
  t.stamp(1, 3, `
    .......P
    .......LP
    .......WL
    .......WLP
    .......WLLPP
    ........LLLPPPP
    .........LLPPPP
    ...PPP....PPPPP
    ..PLLLPP...PPLL
    .PLPPPPPP.PLLDD
    .LPPMMMPPPPLDDD
    LPLPPMMMMPDDDDD
    LPLPPMMMMPDDDDD
    PLPPMMDDMPDDDDD
    PLPMMD.DMPDDDDD
    PPMMD...MPDDDDD
    PPMD.....PDDDDD
    PMD......PLDDDD
    P........PLDDDD
    ..........PLDDD
    ..........MPLDD
    ...........MPLL
    ............MPP
    .............MP
    ..............P`, true)
  t.box(8, 13, 16, 8, 'D')
  t.box(9, 12, 14, 10, 'D')
  t.box(10, 22, 12, 1, 'D')
  t.stamp(7, 12, '.PL P P P P P P P P .P ..PL', true)
  t.stamp(9, 13, `
    .........WWWW
    ........WW..WW
    WW..WW......WW
    .WWWW......WW
    ..WW......WW
    .WWWW....WW
    WW..WW..WW
    ........WWWWWW
    ........LLLLLL`)
  return t
}

function breakCup() {
  const t = new Tile()
  const cup = tumbler(true)
  // Two displaced pieces share the same jagged break and exposed bright edges.
  const cut = [21,21,20,19,19,18,17,16,16,15,15,16,17,16,15,14,13,12,12,11,10,9,8,8]
  cup.pixels.forEach((ink, i) => {
    if (ink === '0') return
    const x = i%size, y = Math.floor(i/size)
    const d = y-cut[x-4]
    if (d < 0) t.dot(x-2, y-1, d === -1 ? 'W' : ink)
    else t.dot(x+2, y+1, d === 0 ? 'L' : ink)
  })
  t.stamp(25, 3, '....W ..WL .WL .L')
  t.stamp(28, 10, 'LL P')
  t.stamp(2, 22, 'LL .WL .P')
  t.stamp(5, 27, '.L WP')
  t.stamp(20, 10, '..W .LP')
  t.stamp(8, 19, 'WL .P')
  return t
}

function judgement() {
  const t = new Tile()
  t.stamp(1, 10, `
    WW
    WLLL
    WLLLLLL
    .WWLLLLL
    ..PLLLLP
    .WWPPPLP
    .WLLLLLP
    ..WWLLLP
    ...PPLLP
    ...WLLLP
    ....WLLP
    .....WLP`)
  t.stamp(22, 8, `
    ....P
    ....PP
    ....LPP
    ...PLPP
    ...PLLPP
    ..PLLLPP
    ..PLLLPP.P
    .PLLLLPP.P
    .PLLPPLPPP
    .PPPMMLPP
    .PPMMMLPP
    .PMMMLPP
    .PMMMLP
    .PMMPP
    .MPP`)
  const coin = new Tile()
  coin.oval(15.5, 17, 10.9, 11.1, 'P')
  coin.oval(15.5, 17, 9.4, 9.6, 'M')
  coin.oval(15.5, 17, 8.3, 8.5, 'D')
  for (let y = 6; y <= 28; y++) for (let x = 5; x <= 15; x++) {
    const c = coin.pixels[y*size+x]
    if (c !== '0') coin.dot(x, y, c === 'P' ? 'W' : c === 'M' ? 'P' : 'L')
  }
  coin.box(8, 16, 6, 2, 'D')
  coin.box(18, 16, 6, 2, 'W')
  coin.box(20, 14, 2, 6, 'W')
  coin.stamp(19, 3, '.....L ....LP ...LLP ..LLPP LLPPLP LPPPP PPMM')
  t.over(coin)
  const halo = new Tile()
  halo.oval(10.5, 4, 6.8, 2.6, 'W')
  halo.oval(10.5, 4, 4.5, 1.1, 'K')
  t.over(halo)
  return t
}

function kiss() {
  const t = new Tile()
  t.stamp(2, 6, `
    .......PPPPP
    ......PLLLLPP
    .....PLWWLPPPP
    ....PLWLPPPPPP
    ...PLLPPPPPPMP
    ..PLPPPPPMMMMM
    .LPPPPMMMDDDDM
    LPPMMMDKKWWWWW
    .MMDDKKKKKDDDD
    ..PMMDDDDDKKKK
    ..LPPPPLLLPPPP
    ...LPPPPPPPPPP
    ....PPPPPPPPPP
    .....MPPPPPPPP
    ......MMMPPPPP
    ........MMMMMM`, true)
  t.stamp(10, 17, 'WWLLL .LLL')
  t.stamp(19, 16, `
    ..PP
    ..LP
    ..LP
    ..LP
    ..LP
    ..PM
    ..PM
    .LPPM
    LWLPPM
    LWLPPM
    LPPPPM
    .PPPM
    ..MM`)
  t.spark(26, 6)
  return t
}

function refresh() {
  const t = new Tile()
  const arrow = new Tile()
  arrow.stamp(3, 2, `
    ........LLLLLLLL
    .....LLLWWWWWWLLLLL
    ....LWWPPPPPPPPPPPLL
    ...LWLPPPMMMMMMPPPPLL...L
    ..LWLPPM........MPLLL..LL
    .LWLPM............PLLPLLL
    .LLPM..............LLLLLL
    LLPM...........WLLLLLLLLL
    LPPM............WLLLLLLLL
    LPM..............WLLLLLLL
    LPM...............WLLLLLL
    PP.................WLLLLL`)
  arrow.pixels.forEach((ink, i) => {
    if (ink !== '0') {
      t.pixels[i] = ink
      t.pixels[size*size-1-i] = ink === 'W' ? 'L' : ink === 'L' ? 'P' : ink
    }
  })
  const card = new Tile()
  card.box(10, 9, 12, 14, 'L')
  card.box(9, 10, 14, 12, 'L')
  card.box(10, 10, 12, 12, 'D')
  card.stamp(11, 11, shot)
  t.over(card)
  return t
}

function liver() {
  const t = new Tile()
  // Shield rim, with its bottom point showing below the lobes.
  t.stamp(3, 4, `
    ...........LL
    ........LLLPP
    ....LLLLPPPMM
    LLLLPPPMMDDDD
    LPPPMMDDDDDDD
    LPMDDDDDDDDDD
    LPMDDDDDDDDDD
    LPMDDDDDDDDDD
    LPMDDDDDDDDDD
    LPMDDDDDDDDDD
    LPMDDDDDDDDDD
    LPMDDDDDDDDDD
    LPMDDDDDDDDDD
    .LPMDDDDDDDDD
    .LPMDDDDDDDDD
    .LPMDDDDDDDDD
    ..LPMDDDDDDDD
    ..LPMDDDDDDDD
    ...LPMDDDDDDD
    ....LPMDDDDDD
    .....LPMDDDDD
    ......LPPMDDD
    .......LLPMDD
    .........LPPM
    ..........LLP
    ............L`, true)
  const organ = new Tile()
  organ.stamp(4, 2, `
    ..P
    ..LP
    ..WLP
    ..WLLP
    ..WLLLPP
    ...LLLLPP
    ...PLLLPPP
    ....PPPMM`, true)
  organ.stamp(3, 9, `
    .....LLLLLL
    ...LLWWWWLLLP.LLLLL
    ..LWLLPPPPPPPMPLLLLPPPPP
    .LWLPPPPPPPPPMPPPPPPPPPPL
    .LLPPPPPPPPPPMPPPPPPPPPLMP
    LLPPLPPPPPPPPMDPPPPPPPMMM
    LPPPPPPPPPPPPMDMPPPPMMMM
    LPPPPPPPPPPPPMDDMMMMMM
    LPPPPPPPPPPPMDD..MMM
    LPPPPPPPPPPMD
    LPPPPPPPMMM
    LPPPPPMMM
    .PPPPMM
    .LPPM
    ..MM`)
  t.over(organ)
  return t
}

function drunk() {
  const t = new Tile()
  t.stamp(2, 2, `
    ....................PL
    ...................PLWL
    ..................DPLWLP
    .................WLDPPLLP
    ................WLPLDPPM
    ...............WLMPPPLD
    ..............WLMMPPLLP
    .........LLLLWLMMPPLLP
    .......LWWLLLPMMPPLLP
    ......LWLPPPPPPLLLLP
    .....LWLPPPPPPPPPPLP
    ....LWLPPPPPPPPPPPLP
    ...LWLPPPPPPPPPPPPMP
    ..LWLPPPPPPPPPPPPMMP
    .LWLPPPPPPPPPPPPMMM
    .WLLPPPPPPPPPPPPMMM
    WLPPPPPPPPPPPPPMMM
    WPPPPPPPPPPPPPMMM
    WPPPPPPPPPPPPMMM
    LPPPPPPPPPPPMMM
    .LPPPPPPPPPMMM
    ..LPPPPPPPMMM
    ...LPPPPPMMM
    ....LPPPMMM
    .....LPMMM
    ......LLM`)
  const spiral = `
    .DDDDD
    DWWWWWD
    DWDDDLD
    DWDWDLD
    DWWWDLD
    DDDDDLD
    .LLLLLD`
  t.stamp(4, 15, spiral)
  t.stamp(13, 12, spiral)
  t.stamp(11, 21, '..KK .KPPK KPPK .KK')
  t.stamp(4, 5, '....LP ...W.L ....P L .P')
  t.stamp(23, 18, '..LP .W..P .L..P ..PP ......L .....W.P ......P')
  t.stamp(19, 26, '.PP LLLLPPPP .MMMMMMMM')
  return t
}

function outlined(layer: Tile) {
  const t = new Tile()
  t.over(layer)
  return t
}

const root = join(import.meta.dirname, '../web/astra/skins/minimal')
mkdirSync(join(root, 'cards'), { recursive: true })
function save(name: string, tile: Tile, width: 256 | 512 = 256) {
  writeFileSync(join(root, name + '.png'), tile.png(width))
  console.log(name, width + 'x' + width)
}

save('cup-full', glass(true), 512)
save('cup-empty', glass(false), 512)
save('bottle', outlined(bottle()), 512)
save('coins', coins())
save('candles', outlined(candle()))
const cards = {
  DOUBLE_DRINK: outlined(doubleDrink()),
  BELL_OF_CONFUSION: outlined(bells()),
  STIMULANT: outlined(syringe()),
  COOL_OFF: icePick(),
  INSPECT: inspect(),
  DEVIL_BLESSING: outlined(blessing()),
  BREAK_CUP: outlined(breakCup()),
  HEAVEN_HELL: judgement(),
  VOMIT_KISS: outlined(kiss()),
  RESET_SHOT: outlined(refresh()),
  DEMON_LIVER: liver(),
  BAD_DRUNK: outlined(drunk()),
}
for (const [id, tile] of Object.entries({ ...cards, ICE_PICK: cards.COOL_OFF, DEAD_DRUNK: cards.BAD_DRUNK }))
  save('cards/' + id, tile)
