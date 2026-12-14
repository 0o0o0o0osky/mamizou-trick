import { escapeHTML, app } from './state.js'

export function svg(body, view = '0 0 64 64') {
  return `<svg aria-hidden="true" viewBox="${view}" fill="none">${body}</svg>`
}
export const star = (x,y,r) => `<path transform="translate(${x} ${y}) scale(${r})" fill="currentColor" d="M0-1Q.09-.13 .83-.08 .12.1 .04 1-.16.15-.79.05-.12-.16 0-1Z"/>`

// Five printing passes. Draw the black cuts over the colour and leave the paper exposed last.
function woodcut(block, dye, accent, cuts, paper) {
  return `<path fill="var(--print-ink,#050106)" d="${block}"/>
    <path fill="currentColor" d="${dye}"/>
    <path fill="var(--second,#ff247a)" d="${accent}"/>
    <path fill="var(--print-ink,#050106)" d="${cuts}"/>
    <path fill="var(--ivory,#fff7ee)" d="${paper}"/>`
}

export const brandTanukiLeafSvg = svg(`
  <path fill="#ec9873" stroke="#301922" stroke-width="3" d="M5 51Q20 49 20 31C20 12 44 11 50 29L56 26Q61 46 44 55L47 59Q20 65 5 51Z"/>
  <path fill="#482332" d="M8 51Q17 49 19 39L29 59Q15 58 8 51ZM21 28Q38 33 39 59L31 59Q31 42 20 37ZM31 19Q48 21 54 42L49 50Q44 31 26 24Z"/>
  <path fill="#bcd974" stroke="#263220" stroke-width="2" d="M32 21Q33 5 58 4Q56 26 32 21Z"/>
  <path stroke="#456130" stroke-width="3" d="M28 26Q34 18 49 11"/>
  <path fill="#ffe6a2" d="M13 3L16 12 24 15 16 18 13 27 10 18 2 15 10 12Z"/>`)

export const badges = {
  coins: woodcut(
    'M2 14L12 6 33 5 42 11 43 17Q59 19 63 37L57 53 42 63 26 60 19 55 1 50Z',
    'M4 15L11 10 29 7 39 12 29 18 13 20ZM5 21L23 23 15 28 5 26ZM5 30L17 33 14 38 5 36ZM6 40L15 42 16 50 6 47ZM19 44Q16 25 36 20Q52 17 59 35L55 50 42 59 27 56Z',
    'M25 44Q21 29 38 25L52 30 55 42 46 54 32 52Z',
    'M28 40L41 26 50 40 37 53ZM12 15L25 11 31 13 25 14 19 17ZM52 29L56 38 50 33Z',
    'M4 16L11 10 21 9 12 13ZM20 38Q23 22 40 22L28 28ZM33 40L40 32 38 45ZM51 54L58 43 57 49ZM8 32L11 33 9 36Z'),
  candle: woodcut(
    'M28 33C8 21 34 13 34 0L44 15 48 9Q55 23 43 32L48 51 60 55 53 62 9 61 3 53 15 49 16 30Z',
    'M13 54L19 50 19 32 41 30 45 53 54 55 47 58 12 58ZM23 24Q19 19 26 14L25 21Z',
    'M29 29C19 20 36 14 35 3L41 20 47 14Q48 27 37 30L33 32ZM20 37L31 39 38 34 30 52 21 52Z',
    'M31 26L36 24 35 34 42 32 31 38 20 34 30 34ZM37 43L42 52 36 54ZM13 55L26 54 21 56Z',
    'M29 27Q29 21 37 15L34 23 39 21 36 27ZM17 32L27 34 33 38 42 32 39 41 35 38Q32 49 29 40L25 38 23 49 19 46ZM26 54L43 55 31 57Z'),
  INSPECT: woodcut(
    'M7 20L16 7 31 3 46 9 53 23 49 37 59 47 63 56 53 62 36 46 21 49 7 39 2 27Z',
    'M6 26Q11 2 34 7L47 17 49 26 44 37 33 43 20 44 11 37ZM39 44L45 39 58 54 54 58Z',
    'M13 24L18 15 36 13 44 26 36 37 21 38ZM50 45L54 49 49 52 45 48Z',
    'M13 29Q13 10 31 12L42 17 44 29 35 39 20 38ZM41 43L47 43 42 47ZM7 39L17 43 12 44Z',
    'M7 23Q13 8 26 9L15 15ZM30 14L32 22 40 26 31 28 26 36 24 28 16 25 25 22ZM47 4L50 9 56 10 51 12 48 18 46 11 42 10ZM52 52L57 55 55 56Z'),
  DEVIL_BLESSING: woodcut(
    'M2 1Q14 23 25 14L33 4 43 17Q56 11 61 0Q66 25 52 34L49 44 32 63 15 47 13 36Q-2 26 2 1Z',
    'M4 9Q17 28 30 14L33 9 41 21Q55 14 60 7Q57 25 47 29L44 43 33 57 19 44 16 30Q6 24 4 9Z',
    'M4 6Q16 20 21 19L15 26 9 20ZM45 21L60 8 53 21 46 27ZM27 44L32 32 39 44 33 53Z',
    'M11 19L24 27 32 19 40 27 54 18 49 29 45 34 42 43 37 34 32 30 23 44 19 32ZM31 39L35 43 32 49Z',
    'M3 5Q10 18 18 19L11 18ZM50 20L60 6 57 15ZM32 4L35 15 42 17 34 20 31 27 30 19 23 16 30 14ZM20 41L31 55 23 49Z'),
  DOUBLE_DRINK: woodcut(
    'M0 18L23 10 32 26 40 9 63 17 54 41 45 45 42 53 52 60 29 56 9 62 19 52 17 45 9 43Z',
    'M3 19L21 14 29 33 24 42 13 40ZM41 13L60 19 52 38 42 42 35 32ZM19 43L23 43 25 52 31 54 15 57 22 52ZM40 43L44 44 39 53 46 56 32 54 37 51Z',
    'M9 28L23 23 27 33 23 40 14 38ZM38 24L56 28 48 38 42 39 37 32Z',
    'M5 20L22 15 21 19 10 24ZM42 16L59 20 51 23 40 20ZM15 30L20 28 17 37ZM44 36L52 30 49 36Z',
    'M4 20L8 19 13 37ZM41 23L44 24 40 32ZM54 29L59 21 56 32ZM30 0L34 1 31 14ZM17 3L23 5 26 11ZM41 2L46 6 36 13Z'),
  BELL_OF_CONFUSION: woodcut(
    'M15 12L28 8Q28-3 39 3L41 10Q55 16 51 38L61 52 40 58Q32 67 23 56L4 49Q17 35 15 12Z',
    'M30 9L33 4 37 7 36 11ZM10 47Q20 37 18 21Q23 8 38 13Q50 15 48 38L56 50 30 53ZM24 53L40 54 33 60Z',
    'M15 44L37 41 51 47 52 50 25 49ZM41 17L47 26 45 38 39 39Z',
    'M17 38L31 35 23 41 13 43ZM42 23Q31 15 26 26L27 31 34 33 39 29 36 25 31 27 35 28 31 30 29 26 35 23 43 28 39 35 30 36 33 40 45 34ZM15 47L43 47 49 50 30 51Z',
    'M20 28Q20 13 34 14L25 20ZM20 31L23 27 21 35ZM27 55L34 56 31 59ZM1 28L11 25 3 33ZM5 14L13 20 3 18ZM53 21L61 13 58 22ZM54 27L63 32 55 32Z'),
  COOL_OFF: woodcut(
    'M1 56L24 20 3 16Q14 4 30 9L36 0 48 8 42 16Q60 25 61 45L40 28 12 64Z',
    'M5 56L29 19 36 24 11 60ZM8 15Q37 4 58 40L37 22ZM33 12L38 4 44 7 39 15Z',
    'M6 55L25 28 31 32 10 59ZM42 21L51 26 57 37Z',
    'M14 16L33 14 29 19ZM9 51L18 48 11 47 22 43 16 41 26 38 22 35 31 31 25 44 12 56ZM37 13L45 16 39 25 32 22Z',
    'M11 13Q34 4 53 28L38 16ZM25 30L31 20 34 23ZM4 48L13 33 5 37ZM38 34L46 41 34 56 31 47ZM47 49L60 46 55 56Z'),
  STIMULANT: woodcut(
    'M16 3L46 2 48 15 43 18 44 23Q58 26 57 39L54 60 11 62 7 36Q7 26 20 23L20 18 15 15Z',
    'M19 6L43 5 44 13 19 14ZM24 18L39 17 40 26Q55 28 53 38L50 56 15 58 11 36Q11 29 25 26Z',
    'M12 36L52 32 50 55 16 57Z',
    'M22 6L24 12 26 6ZM32 5L35 12 36 5ZM17 42L50 35 47 52 17 53Z',
    'M35 24L21 44 31 42 27 56 44 36 34 38ZM14 35Q14 30 23 29ZM49 9L54 8 57 1 58 8 64 10 58 12 56 18 54 12Z'),
  DEMON_LIVER: woodcut(
    'M2 5Q13 14 20 13L32 8 44 13Q52 13 62 4L58 30Q55 50 32 63Q10 51 6 30Z',
    'M6 12L19 17 32 12 45 17 58 11 54 30Q51 48 32 58Q15 46 10 30Z',
    'M13 37Q10 15 34 20L52 24 49 32 35 37 24 45 16 44Z',
    'M33 20L35 31 49 30 38 35 28 43 32 32ZM15 47L31 54 25 54Z',
    'M16 35Q14 24 29 23L21 27ZM44 9L46 17 54 19 46 21 44 29 42 21 35 19 42 17ZM33 40L36 45 43 43 33 53 24 48 31 47Z'),
  BAD_DRUNK: woodcut(
    'M2 10L57 3 54 35 39 45 41 52 56 57 13 63 25 53 24 47 9 38Z',
    'M7 13L53 7 50 33 35 43 37 54 44 57 24 59 29 54 28 44 12 35Z',
    'M10 23L51 17 47 32 30 42 14 34Z',
    'M16 24Q32 13 43 24L40 32 34 32 33 38 25 37 24 32 17 32Z',
    'M19 26L26 28 22 31ZM37 24L32 28 37 29ZM14 5L17 12 23 14 15 16 12 22 11 15 4 12 11 10Z'),
  BREAK_CUP: woodcut(
    'M2 9L25 10 36 2 34 16 59 10 53 36 40 46 37 53 50 62 10 61 25 52 26 46 13 40Z',
    'M6 13L26 14 16 32 29 28 24 43 15 38ZM37 19L54 15 49 34 33 45 44 25 32 30ZM27 45L35 44 33 54 41 58 19 58 28 53Z',
    'M12 23L20 19 15 32ZM37 37L48 25 47 34ZM26 12L37 1 30 16ZM47 7L59 0 54 9Z',
    'M4 15L18 15 12 18ZM48 17L51 18 46 30 44 23ZM13 38L25 36 22 40ZM26 57L32 54 30 57Z',
    'M38 3L32 23 46 16 22 52 30 30 19 33ZM5 12L18 11 9 15 13 28ZM2 39L13 42 6 48ZM54 42L62 32 61 44ZM48 49L56 47 56 54Z'),
  HEAVEN_HELL: woodcut(
    'M32 1L61 13 47 24 60 22 52 48 32 62 11 50 1 25 18 29 7 15Z',
    'M4 26L20 32 32 23 44 32 61 24 50 43 33 58 14 45ZM13 14Q28-1 56 13L40 22 21 21Z',
    'M7 30L21 37 30 29 33 58 15 44ZM33 28L43 33 53 32 44 44 36 48Z',
    'M16 14Q30 6 49 13L36 17 23 17ZM15 35L28 40 32 54 21 43ZM38 41L54 35 36 51Z',
    'M9 14Q24 1 42 7L24 9ZM38 20L53 12 48 18ZM31 21L35 30 45 35 34 37 31 46 28 37 19 34 28 31ZM4 15L10 21 0 19ZM50 24L63 13 59 21Z'),
  RESET_SHOT: woodcut(
    'M4 25Q14 1 41 6L52 12 61 4 60 33 50 31 63 40Q41 70 13 50L2 60 3 30 14 31Z',
    'M5 24Q22-1 51 16L58 11 56 30 33 23 43 20Q28 11 5 24ZM61 39Q39 64 14 46L5 53 7 33 29 42 20 44Q36 54 61 39Z',
    'M18 18L33 13 42 18 34 23 26 24ZM24 44L39 38 48 42 34 48Z',
    'M17 34L29 14 46 29 36 49ZM49 13L53 25 40 22 49 21ZM12 37L24 41 13 41 11 48Z',
    'M7 21Q20 5 37 9L21 13ZM22 33L29 20 40 30 32 43ZM39 52L53 43 49 49ZM5 49L6 33 10 38Z'),
  VOMIT_KISS: woodcut(
    'M0 26L17 10 27 9 33 15Q45 1 64 28L47 48 39 48 36 60 25 58 19 47Z',
    'M3 26L19 14 28 13 33 20Q43 4 60 28L48 41 38 44 23 45 14 39Z',
    'M16 32L28 26 45 29 39 42 35 56 28 55 26 39ZM4 9L9 2 13 13ZM46 9L52 0 57 6Z',
    'M5 27L24 21 32 25 43 20 59 28 44 36 39 32 35 47 34 32 28 37 17 34ZM17 40L26 40 26 43ZM39 44L50 37 46 43Z',
    'M10 22L19 14 27 15ZM16 26L25 24 22 32ZM39 24L51 26 43 33ZM28 39L32 38 31 52ZM8 43L17 47 12 55ZM51 45L58 51 52 56Z'),
}
badges.ICE_PICK = badges.COOL_OFF

export const failedImages = new Set()
export function sprite(url, className) {
  return url && !failedImages.has(url) ? `<img class="${className}" src="${escapeHTML(url)}" alt="">` : ''
}
// Flat stamps use the card colour for ink and the stock for cutouts.
const stamp = d => `<path fill="currentColor" fill-rule="evenodd" d="${d}"/>`
const lineArt = d => `<path stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`
const pair = body => body + `<g transform="translate(64) scale(-1 1)">${body}</g>`
const shot = stamp('M21 19H43L40 46H24ZM25 23L26 30H38L39 23Z')
const flatBadges = {
  DOUBLE_DRINK: pair(`<g transform="rotate(10 17 35)">${stamp('M5 16H29L26 54H8ZM9 20L10 31H24L25 20ZM12 47H22V50H12Z')}</g>`)
    + lineArt('M32 4V9M22 6L24 9M42 6L40 9'),
  BELL_OF_CONFUSION: pair(`<g transform="rotate(-17 18 34)">
    ${stamp('M15 16V12H21V16Q28 18 28 30V37L32 44H4L8 37V30Q8 18 15 16ZM13 30H16Q16 23 19 21Q13 21 13 30ZM13 47H23A5 5 0 0 1 13 47Z')}</g>
    ${lineArt('M4 23Q3 15 9 10')}`),
  STIMULANT: `<g transform="rotate(45 32 32)">
    ${stamp('M22 -4H42V1H35V10H46V15H42V45H36V51H33L32 69 31 51H28V45H22V15H18V10H29V1H22ZM26 15V27H38V24H33V21H38V15ZM26 31V34H32V31ZM26 37V40H30V37Z')}</g>
    ${stamp('M19 48Q10 61 19 61Q28 61 19 48Z')}`,
  COOL_OFF: stamp('M11 6H53Q58 11 53 16H37L32 49 27 16H11Q6 11 11 6ZM9 39L18 32H26L28 40 18 36 26 45 21 55 31 48 40 56 37 44 48 35 36 40 38 32H47L55 39V59H9Z'),
  INSPECT: `<circle cx="26" cy="26" r="20" stroke="currentColor" stroke-width="5"/><g transform="translate(-6 -6)">${shot}</g>`
    + stamp('M37 43L43 37 61 54 54 61Z'),
  DEVIL_BLESSING: pair(stamp('M30 20Q15 21 15 4Q22 13 29 11ZM14 27L1 19 8 48Q9 39 15 44Z'))
    + lineArt('M18 30L29 43M29 30L18 43M36 30C38 22 51 26 46 34L36 45H48'),
  BREAK_CUP: stamp('M8 8H50L47 21 32 26 36 20 12 39ZM13 12L14 21H28L39 17 44 18 45 12ZM15 44L27 34 24 41 49 26 44 58H18ZM52 19L60 10 61 22ZM54 30L63 33 55 39ZM51 45L59 53 50 54Z'),
  HEAVEN_HELL: `<circle cx="32" cy="32" r="26" stroke="currentColor" stroke-width="4"/>
    <ellipse cx="21" cy="20" rx="6" ry="3" stroke="currentColor" stroke-width="3"/>`
    + stamp('M32 6A26 26 0 0 1 32 58ZM39 30Q48 27 48 16Q54 32 39 34ZM41 49Q33 44 42 34L44 41 49 35Q52 48 41 49ZM28 47Q19 46 17 40L23 39Q14 38 13 33L20 34 11 26 28 31Z'),
  VOMIT_KISS: stamp('M3 28Q22 6 32 17Q42 6 61 28Q47 46 32 44Q17 46 3 28ZM12 28Q32 24 52 28Q32 36 12 28ZM42 44Q31 60 42 60Q53 60 42 44Z'),
  RESET_SHOT: shot + lineArt('M8 34A24 24 0 0 1 50 16M56 30A24 24 0 0 1 14 48')
    + stamp('M53 5L54 21 38 19ZM11 59L10 43 26 45Z'),
  DEMON_LIVER: stamp('M7 5Q18 18 32 10Q46 18 57 5L54 34Q52 49 32 60Q12 49 10 34ZM32 46C-1 24 26 16 32 27C38 16 65 24 32 46Z'),
  BAD_DRUNK: stamp('M4 45L22 25Q26 21 32 24L42 13 51 21 40 32Q43 37 38 42L20 61ZM14 40L25 51 34 41 23 30Z')
    + lineArt('M47 45C39 52 55 59 59 49C64 36 46 30 40 42Q34 54 45 60'),
  RESTRICTION: lineArt('M20 28V18A12 12 0 0 1 44 18V28')
    + pair(`<rect x="4" y="28" width="15" height="34" rx="7" transform="rotate(-42 12 45)" stroke="currentColor" stroke-width="4"/>`)
    + stamp('M13 24H51V56H13ZM29 41L27 50H37L35 41A6 6 0 1 0 29 41Z'),
  coins: stamp('M32 4A28 28 0 1 0 32 60A28 28 0 1 0 32 4ZM32 9A23 23 0 1 0 32 55A23 23 0 1 0 32 9ZM15 18L25 25Q32 22 39 25L49 18 45 36 32 47 19 36ZM21 30L29 33V37ZM43 30L35 33V37Z'),
  candle: stamp('M33 2C33 10 47 18 34 25C16 23 29 11 33 2ZM19 28H45V54H52V59H12V54H19ZM23 32V44H27V32Z'),
}
flatBadges.ICE_PICK = flatBadges.COOL_OFF
flatBadges.DEAD_DRUNK = flatBadges.BAD_DRUNK
badges.DEAD_DRUNK = badges.BAD_DRUNK
const cardAliases = { BAD_DRUNK: 'DEAD_DRUNK', DEAD_DRUNK: 'BAD_DRUNK', COOL_OFF: 'ICE_PICK', ICE_PICK: 'COOL_OFF' }

export function icon(id) {
  const assets = app.skin.assets
  const url = id === 'candle' ? assets?.candles : id === 'coins' ? assets?.coins
    : assets?.cards?.[id]
  return sprite(url,'icon-sprite') || sprite(assets?.cards?.[cardAliases[id]],'icon-sprite')
    || svg((app.minimal ? flatBadges[id] : null) ?? badges[id] ?? star(32,32,28))
}

export function glass(i, label, empty = false) {
  const img = sprite(empty ? app.skin.assets?.cupEmpty : app.skin.assets?.cupFull, 'cup-sprite')
  if (img) {
    if (!label) return img
    const badge = svg(`<text x="70" y="50" text-anchor="middle" font-weight="900"
      font-size="${Math.min(54, 118 / label.length)}" fill="currentColor" stroke="#050106"
      stroke-width="8" stroke-linejoin="round" paint-order="stroke">${escapeHTML(label)}</text>`,'0 0 140 64')
    return `<span class="cup-art">${badge}${img}</span>`
  }
  const size = Math.min(67, 116 / Math.max(1,label.length))
  if (app.minimal) {
    const tint = 'var(--hot)'
    return svg(`
      <path d="M21 67Q13 67 14 75L26 166Q27 174 35 174H105Q113 174 114 166L126 75Q127 67 119 67Z"
        fill="var(--surface)" stroke="var(--muted)" stroke-width="4" ${empty ? 'stroke-dasharray="9 7"' : ''}/>
      ${empty ? '' : `<path d="M24 95H116L107 163Q107 167 102 167H38Q33 167 33 163Z" fill="var(--second)"/>
        <path d="M24 95H116" stroke="${tint}" stroke-width="3"/>`}
      <text x="70" y="54" text-anchor="middle" font-size="${Math.min(56,size)}" font-weight="700"
        fill="currentColor">${escapeHTML(label)}</text>`, '0 0 140 184')
  }
  const numeral = label ? `<text x="70" y="${app.woodland ? 81 : 56}" text-anchor="middle"
    font-size="${size}" font-weight="900" fill="currentColor" stroke="#050106"
    stroke-width="9" stroke-linejoin="round" paint-order="stroke">${label}</text>` : ''
  if (app.woodland) {
    // The reflected rim is broken up where the lacquer catches the light.
    return svg(`<defs>
      <linearGradient id="lacq${i}"><stop stop-color="#500707"/><stop offset=".23" stop-color="#fb4822"/><stop offset=".53" stop-color="#ba180d"/><stop offset=".84" stop-color="#4c0408"/><stop offset="1" stop-color="#fd6625"/></linearGradient>
      <linearGradient id="sake${i}" x2=".2" y2="1"><stop stop-color="#fff5ba"/><stop offset=".53" stop-color="#fbb63e"/><stop offset="1" stop-color="#d35411"/></linearGradient>
    </defs>
    <path fill="#190705" d="M2 108Q4 92 65 92Q139 90 138 112Q122 147 91 158L98 174Q79 187 43 177L49 157Q16 146 2 108Z"/>
    <path fill="url(#lacq${i})" d="M55 153L84 154 91 173Q71 179 49 174ZM7 111Q63 137 132 110Q110 157 68 157Q28 154 7 111Z"/>
    <path fill="#730907" d="M7 109C9 90 131 91 132 110C128 132 8 131 7 109"/>
    <path fill="#e93e14" d="M10 110Q31 87 111 102Q49 95 21 116ZM126 107L111 122 119 118Z"/>
    ${empty ? '' : `<path fill="url(#sake${i})" d="M16 113C26 98 118 98 125 113Q117 128 66 125Q28 125 16 113"/>
      <path fill="#fff3be" d="M21 114Q33 102 84 105C126 107 96 117 64 116Q44 115 61 111Q55 114 70 114C91 113 110 106 62 108L30 113 42 109ZM78 123Q104 120 113 113L114 117Z"/>
      <path fill="#c94914" d="M37 111Q61 127 100 115Q83 123 46 119L52 118Z"/>`}
    <path fill="#ffdc74" d="M3 110Q13 88 103 96Q21 92 3 114ZM112 98Q141 102 132 116L129 107ZM8 116Q42 130 94 125L79 128 48 128 23 124ZM97 125L126 117 117 123ZM25 137Q54 164 102 146Q69 165 25 137M48 172L73 175 90 171Q78 179 48 172Z"/>
    <path fill="#270505" d="M26 128L42 134 34 133 53 146ZM90 131L122 123 104 136 113 127ZM54 159L77 164 52 164Z"/>
    <path fill="#fff4df" d="M11 106L30 100 17 106ZM16 119L31 122 41 129 28 125ZM38 135L58 144 48 143ZM57 166L64 167 53 172Z"/>
    <g class="glint" color="#fff6c4">${star(23,103,10)}${star(121,122,6)}</g>${numeral}`, '0 0 140 184')
  }
  return svg(`<defs>
    <linearGradient id="crystal${i}">
      <stop stop-color="#fff2ee"/><stop offset=".13" stop-color="#892455"/><stop offset=".28" stop-color="#ffbad8"/>
      <stop offset=".47" stop-color="#662150"/><stop offset=".7" stop-color="#f764aa"/><stop offset=".88" stop-color="#431631"/><stop offset="1" stop-color="#fff9ec"/>
    </linearGradient>
    <linearGradient id="wine${i}" x2=".14" y2="1">
      <stop stop-color="#ff529d"/><stop offset=".31" stop-color="#ed0051"/><stop offset=".7" stop-color="#870020"/><stop offset="1" stop-color="#ff247a"/>
    </linearGradient>
  </defs>
  <path fill="#050106" d="M14 77Q22 64 78 66Q131 68 126 82L114 165 108 174 84 181 55 180 31 172 26 161Z"/>
  <path fill="url(#crystal${i})" d="M19 81L120 80 109 164 104 169 81 176 54 175 32 166Z"/>
  <path fill="#23051e" d="M25 86Q69 99 115 83L105 154Q77 164 37 155Z"/>
  <path fill="#922a5d" d="M30 90L51 96 55 153 43 150ZM82 95L108 88 97 152 86 154Z"/>
  ${empty ? '' : `<path fill="url(#wine${i})" d="M28 105Q67 92 112 105L104 151 81 157 58 156 37 152Z"/>
    <path fill="#630322" d="M31 109L46 114 50 152 42 149ZM102 112L107 108 100 149 82 155 98 143 91 144Z"/>
    <path fill="#ff247a" d="M41 139L54 146 75 147 60 151 87 147 71 155 51 152ZM80 115L105 109 99 127 97 115Z"/>
    <path fill="#ff78a5" d="M28 105C45 96 94 96 112 105Q96 115 56 112L33 110Z"/>
    <path fill="#fff0d8" d="M33 105Q46 99 83 101L54 104 61 105 41 107ZM88 102L105 105 96 107ZM65 112L89 110 82 113Z"/>
    <path fill="#ff9888" d="M52 116L59 119 55 130ZM86 138L90 135 88 142ZM70 145L73 141 75 145Z"/>`}
  <path fill="#1b0318" d="M17 78C25 66 112 64 122 79Q117 93 65 92Q21 91 17 78M32 163L49 160 58 175 42 168ZM64 161L81 163 67 175ZM88 173L108 154 103 166ZM18 91L28 120 21 111Z"/>
  <path fill="#bb5181" d="M24 79Q48 66 103 75L68 73 39 78 31 83ZM79 89L118 80 114 86Z"/>
  <path fill="#ffafd0" d="M27 90L46 94 43 101 33 100ZM56 96L65 94 62 109 59 138ZM98 92L111 88 104 109ZM49 159L76 160 65 166ZM87 165L105 156 94 165Z"/>
  <path fill="#fff7ee" d="M17 81Q18 70 67 69L42 73 46 74 24 78ZM84 70L113 73 119 80 109 75ZM24 82Q34 88 75 89L56 92 32 88ZM91 89L120 80 111 86ZM22 86L30 93 34 131 29 116 31 122ZM40 96L43 97 45 121ZM113 95L118 89 111 122 112 106 106 134ZM34 139L40 154 35 151ZM39 158L52 162 57 171 46 166ZM76 172L84 163 94 162ZM61 176L86 173 79 176Z"/>
  <path fill="#050106" d="M29 73L13 78 21 69ZM43 152L55 157 82 159 54 158ZM34 168L58 180 44 178ZM103 170L118 154 109 172Z"/>
  <g class="glint" color="#fff7ee">${star(25,81,10)}${star(106,150,6)}</g>${numeral}`, '0 0 140 184')
}
