import { app, htmlText } from './state.js'
import { sprite, svg, glass, badges, star } from './icons.js'

// The bottle origins sit on the shelf. Reuse the four cuts at different heights and tilts.
function cellarBottles() {
  return `<g id="crossLabel" fill="#ff88ba">
      <path d="M-1-32L2-33 1-28 6-29 6-26 1-25 0-17-2-24-6-24-6-27-1-27Z"/>
    </g>
    <g id="skullLabel">
      <path fill="#ff8dc7" d="M-6-20C-16-32 2-40 8-30Q12-24 5-21L4-17 2-16 1-20 0-16-4-17Z"/>
      <path fill="#26051d" d="M-7-29Q1-29-3-24Q-7-23-7-29M2-24Q1-29 7-30Q7-23 2-24M-1-24L1-21-2-21Z"/>
    </g>
    <g id="decanter">
      <path d="M-13 0L-17-6C-9-17-19-31-7-39L-4-42-5-61-8-67-2-76 6-72 8-65 4-61 6-41C22-32 8-19 17-6L13-1Z"/>
      <path fill="#b31562" fill-opacity=".66" d="M-11-31Q0-35 12-32L10-22 14-8-12-7Z"/>
      <path fill="#ff6db5" d="M-7-67L-3-74-2-68-5-62ZM-5-58L-1-59-2-42-4-39ZM-6-37Q-14-32-10-19L-7-32ZM10-33L13-29 11-21ZM-13-6L11-7-7-4Z"/>
      <use href="#crossLabel"/>
    </g>
    <g id="crooked">
      <path d="M-12 0L-14-28Q-15-35-4-42L-9-57-12-59-11-65-1-68 2-61 0-58 5-43 14-38 13-4 9 0Z"/>
      <path fill="#890844" d="M-12-35L10-32 11-6-10-3Z"/>
      <path fill="#f54495" opacity=".55" d="M-10-27L8-29 9-16-9-12ZM5-39L11-36 10-7 8-34Z"/>
      <path fill="#ff6db5" d="M-10-63L-2-66-6-62ZM-8-56L-5-57-3-43ZM-4-40L-10-33-10-15-13-31ZM-9-9L6-6-9-6Z"/>
      <path fill="#190515" d="M-6-25L4-27-3-23 5-23-7-19 3-20-5-17Z"/>
    </g>
    <g id="hornFlask">
      <path d="M-12 0L-16-30-19-47Q-9-35-6-40L-5-59-8-61-6-67 5-68 8-61 5-58 6-41Q12-35 18-49L15-29 12-2Z"/>
      <path fill="#ce135f" opacity=".6" d="M-13-31Q4-28 12-33L9-5-10-5Z"/>
      <path fill="#ff6db5" d="M-16-42L-10-35-6-37-10-32ZM-6-65L4-66-5-63ZM-4-58L-1-58-3-40ZM15-43L13-35 9-35ZM-12-30L-9-30-9-13ZM-10-6L7-4-10-3Z"/>
      <use href="#skullLabel"/>
    </g>
    <g id="phial">
      <path d="M-10 0C-17-6-20-24-11-34L-4-40-3-52-6-56-4-61 5-60 6-53 4-51 3-40Q23-28 11-1Z"/>
      <path fill="#eb1376" opacity=".54" d="M-13-26Q0-23 14-27L11-9Q4-6-11-7Z"/>
      <path fill="#ff6db5" d="M-5-55L-3-59 5-58ZM-4-38Q-18-29-12-15L-9-30ZM11-29L14-24 12-17ZM-11-6L7-5-6-3Z"/>
      <use href="#crossLabel" y="7"/>
    </g>`
}

export function hellBarBackdrop() {
  const shapes = ['decanter','crooked','hornFlask','phial','crooked']
  const shelf = (y, x, count, seed) => {
    const flasks = Array.from({length:count}, (_,i) => {
      const n = seed + i * 7
      const h = (82 + (n * 13) % 36) / 100
      const w = (n % 3 ? 1 : -1) * (.76 + n % 5 * .036)
      return `<use href="#${shapes[n % shapes.length]}" transform="translate(${x + i*32 + n%4} ${y}) rotate(${(n+i*3)%7-3}) scale(${w} ${h})"/>`
    }).join('')
    return `<g fill="#130312">${flasks}</g>
      <g transform="translate(0 ${y})">
        <path fill="#10020e" d="M-190-4L-49-2 114-5 188-4 182 11 45 9-54 12-184 9Z"/>
        <path fill="#78133f" d="M-176-4L-53-4 15-3-130-1ZM28-3L155-6 169-4 102-3Z"/>
      </g>`
  }
  function bay(center, seed) {
    const radius = center ? 174 : 66
    const outline = center
      ? 'M-174 607L-171 274Q-166 176-3 101Q151 162 172 264L174 607Z'
      : 'M-67 608L-65 163Q-13 128 65 159L67 607Z'
    const bars = Array.from({length:center ? 15 : 6},(_,i) => {
      const x = -radius + (center ? 17 : 12) + (center ? 22.4 : 21.4) * i
      const wobble = (i * 5 + seed) % 7 - 3
      return `<g transform="translate(${x} 0)">
          <path fill="url(#wrought)" d="M-4 89L4 88 3 203 5 242Q${wobble+3} 410 4 605H-4L-3 391-5 337-3 226Z"/>
          <path fill="#d73579" opacity=".56" d="M-4 128L-2 171-4 229ZM-4 327L-2 401-4 453ZM-4 482L-2 510-4 574Z"/>
        </g>`
    }).join('')
    const rails = [252,361,468,573].map((y,row) => `<g transform="translate(0 ${y})">
        <path fill="#120110" d="M-185 1L-103-2-57 0 133-2 181 0 181 9-42 7-181 11ZM-181-12L123-15 180-11-119-8Z"/>
        <path fill="#7d1c49" d="M-171 0L-51-2-32 0-142 2ZM17 0L149-3 154-1Z"/>
        <use href="#clamp" x="${center ? -72 : -11}"/><use href="#clamp" x="${center ? 70 : 32}" y="${row%2}"/>
      </g>`).join('')
    return `<path d="${outline}" fill="#38051f" stroke="#080109" stroke-width="53"/>
      <path d="${outline}" fill="url(#cellarLight)" stroke="#48132d" stroke-width="24"/>
      <clipPath id="recess${seed}"><path d="${outline}"/></clipPath>
      <g clip-path="url(#recess${seed})">
        <path d="${outline}" fill="url(#shaftLight)"/>
        ${[251,360,467,572].map((y,row) => shelf(y,center ? -161 : -49,center ? 11 : 4,seed+row*3)).join('')}
        ${bars}${rails}
        ${center ? '<use href="#tracery"/><use href="#tracery" transform="scale(-1 1)"/>' : ''}
        <path d="${outline}" fill="none" stroke="#120210" stroke-width="13"/>
      </g>`
  }
  const pillars = [331,516,925,1109].map((x,i) =>
    `<use href="#carving" transform="translate(${x} 0) scale(${i<2 ? 1 : -1} 1)"/>`).join('')
  const masonry = Array.from({length:12},(_,row) => `<g transform="translate(${row%2 ? -75 : -16} ${row*54})">
      <path d="M0 3L98 6 110 3 196 9 280 6 418 12 308 13 204 15 88 9Z M103 5L110 9 107 56 104 48ZM237 9L242 11 243 61 236 53Z"/>
    </g>`).join('')
  return `<svg viewBox="0 0 1440 600" preserveAspectRatio="none">
    <defs>
      <radialGradient id="cellarLight" cy=".42" r=".69">
        <stop stop-color="#ffe9f4"/><stop offset=".56" stop-color="#ffacd8"/><stop offset=".74" stop-color="#ff4fa3"/>
        <stop offset=".9" stop-color="#8b0744"/><stop offset="1" stop-color="#1d0314"/>
      </radialGradient>
      <linearGradient id="shaftLight" x2="0" y2="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(0 140) scale(109)" spreadMethod="repeat">
        <stop stop-color="#8b0744" stop-opacity=".3"/><stop offset=".19" stop-color="#ffe9f4"/>
        <stop offset=".44" stop-color="#ffe9f4" stop-opacity=".94"/><stop offset="1" stop-color="#ff4fa3" stop-opacity=".25"/>
      </linearGradient>
      <linearGradient id="wrought" x2="0" y2="1"><stop stop-color="#5e032f"/><stop offset=".4" stop-color="#29021c"/><stop offset="1" stop-color="#0a010c"/></linearGradient>
      <linearGradient id="timber"><stop stop-color="#0b0109"/><stop offset=".18" stop-color="#390c20"/><stop offset=".27" stop-color="#140212"/><stop offset=".76" stop-color="#080108"/><stop offset="1" stop-color="#36071b"/></linearGradient>
      ${cellarBottles()}
      <g id="clamp">
        <path fill="#100110" d="M-8-17L9-19 7 11-7 14Z"/><path fill="#9c3465" d="M-5-12L0-15 1-11-4-10ZM-5 5L-2 2 1 5-3 7Z"/>
      </g>
      <g id="tracery" fill="#160214">
        <path d="M-85 600L-80 249Q-82 161 0 110V128Q-67 174-64 237L-63 316-66 479-63 602ZM-170 248Q-160 190-123 174L-121 145-117 170Q-83 192-76 229L-78 250Q-101 192-120 189Q-149 205-170 266Z"/>
        <path fill="#620c36" d="M-80 234Q-76 153-4 118Q-63 154-76 219L-76 384ZM-72 422L-69 558-72 537Z"/>
      </g>
      <g id="carving">
        <path fill="url(#timber)" d="M-34 0H36L29 204 26 260 29 587H-27L-24 273-32 219Z"/>
        <path fill="#080109" d="M-38 87L39 84 32 115-30 113ZM-35 216L37 213 27 237-25 235ZM-30 247L31 245 27 260-28 262ZM-30 504L34 501 30 518-29 521Z"/>
        <path fill="#4c112b" d="M-34 94L-1 88 36 88-20 95ZM-29 107L20 106 7 110ZM-32 219L32 216-23 223ZM-26 249L18 248-25 253ZM-23 268L-19 409-24 491ZM22 288L24 401 21 433ZM-28 506L27 504-7 509Z"/>
        <path fill="#29081b" d="M1 119Q32 162 2 209Q-31 161 1 119L-6 166 2 198 10 166ZM-14 262Q0 300 13 263L11 412 3 475-4 439-11 476Z"/>
        <path fill="#0a010b" d="M-3 288L5 281 4 403-2 424ZM-19 121L-9 145-18 169ZM13 194L24 147 20 191Z"/>
        <path fill="#992755" opacity=".6" d="M-27 134L-23 173-25 199ZM-26 300L-24 349-26 364ZM26 404L27 489 24 477ZM-30 226L-9 223-27 228Z"/>
      </g>
      <g id="brick" fill="#442034">${masonry}</g>
      <g id="stud"><path fill="#57405a" d="M-5-3L2-6 6 1 3 6-4 5Z"/><path fill="#b8979f" d="M-4-1L0-5 3-3Z"/></g>
    </defs>
    <path fill="#110512" d="M0 0H1440V600H0Z"/>
    <use href="#brick" transform="skewY(9) translate(0 -70)"/><use href="#brick" opacity=".48" transform="translate(1440 -65) scale(-1 1) skewY(6)"/>
    <g transform="translate(0 14) rotate(-3 92 370)">
      <path fill="#06040c" d="M-21 601L-15 185 148 204 162 586Z"/>
      <path fill="#2d182c" d="M-8 206L135 219 135 224ZM139 222L147 490 139 420ZM-6 269L96 278 93 359-9 352Z"/>
      <path fill="#09040f" d="M-5 273L86 284 90 354-8 348Z"/>
      <path fill="#473048" d="M3 272L66 356 60 356ZM37 276L89 344 89 333ZM-9 348L54 279 60 280ZM24 352L89 287 89 294Z"/>
      ${[224,308,392,476,560].map(y=> `<use href="#stud" x="49" y="${y}"/><use href="#stud" x="132" y="${y+5}"/>`).join('')}
      <path fill="#8a6041" d="M45 428L74 426 74 474 47 475Z"/><path fill="#30212a" d="M48 439Q60 423 72 440L62 454 65 467 55 466 57 454Z"/>
    </g>
    <path fill="#1d0515" d="M274 0H1158L1142 600H282Z"/>
    <path fill="#060109" d="M287 141L277 49 533 71 698 15 895 64 1156 46 1135 142Q1013 45 901 148Q815 70 719 62Q602 91 554 156Q420 51 287 141Z"/>
    <path fill="#54122e" opacity=".68" d="M324 100L474 80 522 90 437 87ZM930 80L1044 73 1128 87ZM495 202Q541 96 713 57Q565 100 495 215ZM736 64Q905 108 954 224Q889 107 736 64Z"/>
    <g transform="translate(425 0)">${bay(false,1)}</g>
    <g transform="translate(1015 -3)">${bay(false,4)}</g>
    <g transform="translate(720 0)">${bay(true,8)}</g>
    <path fill="#4a0c27" d="M532 253Q558 157 721 81Q570 162 532 265ZM732 86Q879 145 906 248Q863 145 732 86ZM350 151Q403 108 508 146Q419 116 350 155ZM939 142Q999 110 1085 139L1004 128Z"/>
    ${pillars}
  </svg>`
}

export function chains() {
  const strand = Array.from({length:26}, (_,i) =>
    `<use href="#ironLink" transform="translate(${2*Math.sin(i*.3)} ${i*24}) rotate(${i%2 ? -6 : 4})"/>`).join('')
  return `<svg viewBox="0 0 1440 600" preserveAspectRatio="none">
    <defs>
      <g id="ironLink">
        <path fill="#030105" fill-rule="evenodd" d="M-9 0L-6-9 6-11 10-5 8 10-4 13-9 9ZM-4-5L-3 6 4 5 4-6ZM-3 2L2 0 4 24-3 27Z"/>
        <path fill="#8e355c" d="M-7-7L1-9-6-5-8 1ZM6 1L8-5 7 8ZM-2 9L0 16-2 18Z"/>
      </g>
      <g id="strand">${strand}</g>
    </defs>
    <use href="#strand" x="503"/><use href="#strand" x="933" y="-12"/>
  </svg>`
}

// The counter has its own perspective. Props can rise above its lip without covering a cup.
export function counterArt() {
  if (app.minimal) return `<svg viewBox="0 0 1440 450" preserveAspectRatio="none" fill="none">
    <path d="M28 18H1412V22H1416V26H1420V424H1416V428H1412V432H28V428H24V424H20V26H24V22H28Z"
      stroke="var(--divider)" shape-rendering="crispEdges"/>
    <path d="M36 56V34H58M1382 34H1404V56M36 394V416H58M1382 416H1404V394"
      stroke="var(--edge)" stroke-width="2"/>
  </svg>`
  const edge = `<path fill="var(--ink)" d="M0 1L196-6 370-3 465 0 742-6 864-1 1062-5 1440-1V12L1355 8 1203 15 657 10 518 14 350 9 313 12 0 10Z"/>
    <path fill="var(--edge)" d="M2 7L326 3 369 10 176 6ZM410 8L644 0 701 4 560 5ZM747 4L953 4 1124-1 986 7ZM1150 5L1399 3 1346 8Z"/>`
  if (app.woodland) return ''
  const scratches = Array.from({length:37},(_,i) => {
    const x = (i*311)%1420, y = (i*97)%440
    return `<path d="M${x} ${y}l${43+i%6*23} -4 -28 3Z"/>`
  }).join('')
  return `<svg viewBox="0 0 1440 450" preserveAspectRatio="none">
    <defs>
      <linearGradient id="baize" x2=".15" y2="1">
        <stop stop-color="#260c20"/><stop offset=".5" stop-color="#120911"/><stop offset="1" stop-color="#08040b"/>
      </linearGradient>
      <radialGradient id="wick"><stop stop-color="#ff247a" stop-opacity=".47"/><stop offset="1" stop-color="#ff247a" stop-opacity="0"/></radialGradient>
      <g id="taper">
        <path fill="url(#wick)" d="M-64-168H64V-40H-64Z"/>
        <path fill="#09030a" d="M-26-3L-19-10-15-52-19-61-15-74-3-76-4-84 1-84 3-75 15-76 17-51 14-48 18-9 29 0 16 5-19 4Z"/>
        <path fill="#b58e93" d="M-22-2L-14-7-11-67 12-70 13-15 21 1 4 3Z"/>
        <path fill="#6e475b" d="M-10-69L12-70 13-16 19-1 5-4 3-39-3-58ZM-12-36L-9-23-13-5Z"/>
        <path fill="#ffdbcf" d="M-15-68L-11-73 1-69 12-74Q17-69 11-51L8-67 3-63Q5-35-2-40Q-6-40-5-61L-10-61-12-46ZM-12-16L-8-36-8-10-19-5ZM3-18L11-3 5-6Z"/>
        <path fill="#250718" d="M-10-72L-3-73-5-89 1-85 2-72 11-73 0-69Z"/>
        <path fill="#ff247a" d="M-1-80C-24-85 5-121 0-140C18-107 13-87 3-78Z"/>
        <path fill="#ffabd4" d="M-2-83C-11-92 4-105 4-120L8-95 4-82Z"/>
        <path fill="#fff7ee" d="M0-80Q-5-89 4-100L3-84Z"/>
      </g>
      <g id="grimoire">
        <path fill="#060208" d="M0-42L106-52 142-37 139-8 33 7-1-2Z"/>
        <path fill="currentColor" d="M3-39L105-49 135-37 34-26ZM3-37L30-23 32 3 1-7ZM33 0L135-14 138-10 34 4Z"/>
        <path fill="#8a5962" d="M34-21L133-33 131-16 35-3Z"/>
        <path fill="#36162b" d="M34-19L127-31 50-18 68-18 35-13ZM64-9L115-18 126-18Z"/>
        <path fill="#b89068" d="M6-34L11-31 10-7 7-10ZM24-25L27-24 26-4 23-6ZM35-21L84-27 52-20Z"/>
      </g>
      <g id="matCorner" fill="#af6b90">
        <path d="M308 279L431 24 688 31 482 34 452 38 437 53 425 56 385 137 412 77ZM428 88L366 214 380 172ZM465 39L545 37 479 42Z"/>
        <path d="M430 59Q464 9 496 48Q477 32 473 53L484 47Q465 74 461 44Q437 49 438 77L443 67Q441 91 417 103Q433 84 430 59Z"/>
        <path d="M445 31L451 45 441 65 439 47ZM410 113L418 91 421 106 407 136Z"/>
      </g>
    </defs>
    ${edge}
    <path fill="#130710" d="M415 15L659 19 818 14 963 18 1161 412 1073 407 937 419 531 415 385 420 200 409Z"/>
    <path fill="url(#baize)" d="M431 26L947 22 1134 400 222 402Z"/>
    <use href="#matCorner"/><use href="#matCorner" transform="translate(1377 -3) scale(-1 1)"/>
    <g fill="#f7b6da" opacity=".15">${scratches}</g>
    <path fill="#09040d" opacity=".72" d="M230 102L414 71 457 103 316 125ZM917 110L1011 85 1128 105 993 129Z"/>
    <use href="#grimoire" transform="translate(282 104) rotate(-3)" color="#811538"/>
    <use href="#grimoire" transform="translate(288 48) rotate(6) scale(.92 1)" color="#2c1733"/>
    <use href="#taper" transform="translate(382 20) scale(.67 .73)"/>
    <use href="#taper" transform="translate(1003 83) scale(.86 1.14)"/>
    <use href="#taper" transform="translate(979 104) scale(.7 .59)"/>
    <use href="#taper" transform="translate(1026 112) scale(.66 .76)"/>
  </svg>`
}

export function minimalBackdrop() {
  return `<svg viewBox="0 0 1440 560" preserveAspectRatio="none">
    <defs>
      <pattern id="panelGrid" width="48" height="48" patternUnits="userSpaceOnUse">
        <path d="M48 0H0V48" stroke="var(--divider)" stroke-opacity=".32" fill="none"/>
      </pattern>
      <radialGradient id="horizon" cy="84%" r="68%">
        <stop stop-color="var(--raised)"/><stop offset="1" stop-color="var(--ink)"/>
      </radialGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#horizon)"/>
    <rect width="100%" height="100%" fill="url(#panelGrid)"/>
  </svg>`
}

export function geidonteiBackdrop() {
  const ribs = Array.from({length:11},(_,i) =>
    `<path d="M-62 ${i*14-70}q48 12 128 -1q-64 17 -128 1Z"/>`).join('')
  const sprig = Array.from({length:13},(_,i) =>
    `<use href="#momiji" fill="${['#c84518','#631812','#f08329'][i%3]}" transform="translate(${i*24} ${(i*37)%81}) rotate(${i*43}) scale(${.5+i%4*.21})"/>`).join('')
  return `<svg viewBox="0 0 1440 600" preserveAspectRatio="none">
    <defs>
      <linearGradient id="night" x2=".12" y2="1">
        <stop stop-color="#141521"/><stop offset=".45" stop-color="#4a5660"/><stop offset=".73" stop-color="#e89b60"/><stop offset="1" stop-color="#361c21"/>
      </linearGradient>
      <radialGradient id="paper"><stop stop-color="#fff4a7"/><stop offset=".55" stop-color="#ff983b"/><stop offset=".95" stop-color="#a62814"/></radialGradient>
      <radialGradient id="light"><stop stop-color="#ffb53c" stop-opacity=".73"/><stop offset="1" stop-color="#fc4910" stop-opacity="0"/></radialGradient>
      <pattern id="shoji" width="90" height="120" patternUnits="userSpaceOnUse">
        <path fill="#251111" d="M0 0H90V120H83L85 7 8 9 6 120H0ZM42 5L47 9 46 120 43 120ZM4 64L90 58 87 63Z"/>
      </pattern>
      <path id="shade" d="M-34-81Q-70-64-61 23Q-58 75-30 81L30 82Q64 70 60 2Q63-70 31-81Z"/>
      <clipPath id="ribMask"><use href="#shade"/></clipPath>
      <g id="lantern">
        <path fill="url(#light)" d="M-202-202H202V202H-202Z"/>
        <path fill="#180c0b" d="M-3-344L3-347 1-92 37-95 34 85 4 94 1 115-3 117-5 91-34 93-38-92-2-94Z"/>
        <use href="#shade" fill="url(#paper)" stroke="#33100a" stroke-width="6"/>
        <g clip-path="url(#ribMask)" fill="#6c1e0d" opacity=".65">${ribs}</g>
        <path fill="#ffdb76" d="M-56-25Q-57-67-26-80L-45-61-43-64ZM48 54L58 11 56 44Z"/>
        <path fill="#c03513" d="M-4 101L-12 150-7 146-2 129-2 146 8 153 4 123 13 148 4 103Z"/>
        <text text-anchor="middle" y="27" fill="#421606" font-family="KaiTi,serif" font-size="73" font-weight="900">${htmlText('bottleLabel')}</text>
      </g>
      <path id="momiji" d="M0 20L-4 10-26 14-16 3-35-12-16-8-19-23-7-16 3-36 7-10 20-19 16-5 34-9 20 5 24 12 1 9Z"/>
    </defs>
    <path fill="url(#night)" d="M0 0H1440V600H0Z"/>
    <path fill="#ffdfa8" d="M635 264C588 148 783 86 808 207Q827 300 747 323Q676 343 640 278L652 292 627 248Z"/>
    <path fill="#ffeabe" opacity=".7" d="M560 217L657 212 704 217 609 216 565 224 482 222ZM754 243L893 233 861 241 948 243 784 248ZM681 269L777 266 714 272Z"/>
    <path fill="#3f363d" d="M324 375L514 241 614 320 647 301 766 387 945 254 1068 366V558H324Z"/>
    <path fill="#251f29" d="M333 386L491 291 595 374 566 346 654 393 811 438 912 377 946 346 1047 278V575H340Z"/>
    <path fill="#ffcd82" opacity=".54" d="M499 390L671 380 612 391 717 393 545 400ZM710 427L932 402 884 417 1020 413 834 432Z"/>
    <path fill="url(#shoji)" d="M0 0H488V600H0ZM953 0H1440V600H953Z"/>
    <path fill="#180e0e" d="M0 0H1440V101L950 97 962 600 929 600 926 101 521 106 515 600H478L487 97 0 112ZM113 0H145L141 600H121ZM1276 0H1303L1314 600H1281Z"/>
    <path fill="#905026" d="M508 112L518 110 509 445ZM930 139L939 90 931 388ZM323 88L889 90 529 96Z"/>
    <path fill="#241017" d="M344 98Q504 94 605 148L571 124 729 174 626 152 672 207 598 160 524 139 567 188 471 137Z"/>
    <g transform="translate(368 117) rotate(7)">${sprig}</g>
    <g transform="translate(1034 113) scale(-.78 .75)">${sprig}</g>
    <use href="#lantern" transform="translate(443 234) rotate(-4)"/>
    <use href="#lantern" transform="translate(995 205) rotate(3)"/>
    <use href="#lantern" x="135" y="178"/><use href="#lantern" x="1305" y="188"/>
  </svg>`
}

// Unnumbered, decorative barware only. Standby has no cups in the solver.
export function stillLife() {
  if (app.minimal) {
    const bottle = sprite(app.skin.assets?.bottle, 'skin-img bottle-img') || svg(`
      <path d="M54 32H86V81C86 100 116 101 116 128V207Q116 219 104 219H36Q24 219 24 207V128C24 101 54 100 54 81Z"
        stroke="var(--muted)" stroke-width="4" fill="var(--surface)"/>
      <rect x="49" y="12" width="42" height="14" rx="4" fill="var(--light)"/>
      <rect x="36" y="135" width="68" height="52" rx="6" fill="var(--wash)"/>
      <path d="M49 161H91" stroke="var(--light)" stroke-width="4"/>`, '0 0 140 230')
    return glass('left','',true) + bottle + glass('right','',true)
  }
  const stopper = app.woodland
    ? '<path fill="#923516" d="M49 46L52 23 87 20 92 47Z"/><path fill="#ffd680" d="M56 30L80 24 61 31 83 31 55 39Z"/>'
    : `<path fill="#050106" d="M55 52L43 22 69 1 95 20 84 56Z"/>
       <path fill="#ff247a" d="M58 44L48 23 70 6 90 21 81 46Z"/>
       <path fill="#801039" d="M50 24L85 20 68 45 66 22 61 40Z"/>
       <path fill="#fff7ee" d="M50 22L70 6 60 21ZM71 10L86 19 77 18ZM52 25L61 25 60 37Z"/>`
  const label = app.woodland
    ? `<path fill="#ffe2a7" d="M43 123L98 120 93 199 58 194 44 197Z"/><text x="70" y="173" font-family="KaiTi,serif" text-anchor="middle" font-weight="bold" font-size="41" fill="#501c0a">${htmlText('bottleLabel')}</text>`
    : `<path fill="#050106" d="M30 146L48 135 68 115 87 134 110 141 98 189 72 206 43 192Z"/>
       <g color="#ffd982" transform="translate(38 127)">${badges.DEVIL_BLESSING}</g>
       <path fill="#ffd982" d="M32 147L65 118 43 143ZM84 134L108 141 101 157 103 145ZM46 189L70 200 88 193 71 205Z"/>`
  const bottle = svg(`<defs>
      <linearGradient id="bottle"><stop stop-color="#2e0819"/><stop offset=".24" stop-color="var(--accent)"/><stop offset=".42" stop-color="#530d2e"/><stop offset=".8" stop-color="#210914"/><stop offset="1" stop-color="var(--hot)"/></linearGradient>
    </defs>
    ${stopper}
    <path fill="#050106" d="M49 44L91 41 88 83Q87 99 107 109L123 133 114 216Q85 235 26 220L16 139Q18 121 40 106L52 93Z"/>
    <path fill="url(#bottle)" d="M56 49L83 48 81 86Q81 106 106 116L118 136 109 212 82 221 46 219 31 214 22 137Q26 120 47 110L58 94Z"/>
    <path fill="var(--hot)" d="M26 141L72 129 115 137 107 208 74 215 34 209Z"/>
    <path fill="#1a0210" opacity=".66" d="M34 146L61 153 101 136 112 147 100 206 56 207ZM68 59L81 51 79 93 73 78Z"/>
    <path fill="var(--gold)" d="M48 44L89 43 94 49 91 60 51 63 47 55ZM53 82L89 80 92 93 54 97Z"/>
    <path fill="#6e2410" d="M50 54L81 50 75 56 90 54 86 58 52 60ZM58 87L86 85 82 90 67 91Z"/>
    ${label}
    <path fill="#fff7ee" d="M50 47L73 46 52 51ZM58 65L64 63 59 79ZM59 98L66 99 48 115 29 127 37 114ZM24 139L29 127 32 163ZM91 109L101 114 106 125ZM38 198L46 211 62 217 38 213ZM98 213L108 188 108 206Z"/>
    <g color="var(--ivory)">${star(50,46,11)}${star(112,131,9)}</g>`, '0 0 140 230')
  return glass('left','',true) + (sprite(app.skin.assets?.bottle, 'skin-img bottle-img') || bottle) + glass('right','',true)
}
