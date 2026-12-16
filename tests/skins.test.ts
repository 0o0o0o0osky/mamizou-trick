import assert from 'node:assert/strict'
import test from 'node:test'
import { skins, skinCopy, t } from '../web/astra/modules/state.js'
import { effectLine } from '../web/astra/modules/decisions.js'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { blackVortex, decodePng, downsample, encodePng, trim, whiteBorder } from '../scripts/cut_skin_pngs.ts'
import { scanSkins, skinFile, validManifest } from '../web/astra/skins.ts'

function checkIcon(bytes: Buffer) {
  assert.deepEqual(bytes.subarray(0, 6), Buffer.from([0, 0, 1, 0, 4, 0]))
  let offset = 70
  for (const [index, size] of [16, 32, 48, 256].entries()) {
    const entry = 6 + index*16
    assert.equal(bytes[entry] || 256, size)
    assert.equal(bytes[entry+1] || 256, size)
    assert.equal(bytes.readUInt32LE(entry+12), offset)
    const end = offset + bytes.readUInt32LE(entry+8)
    const frame = decodePng(bytes.subarray(offset, end))
    assert.deepEqual([frame.width, frame.height], [size, size])
    offset = end
  }
  assert.equal(offset, bytes.length)
}

test('desktop branding has a PNG emblem and four valid PNG icon frames', () => {
  const brand = new URL('../web/astra/brand/', import.meta.url)
  const { width, height, data } = decodePng(readFileSync(new URL('emblem.png', brand)))
  assert.deepEqual([width, height], [256, 256])
  assert.ok(data.some((v, i) => i%4 === 3 && v === 255))
  checkIcon(readFileSync(new URL('mamizou.ico', brand)))
})

test('pixel cutter writes binary-alpha blocks and four PNG icon frames', () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'mamizou-pixel-'))
  try {
    const input = join(dir.path, 'raw.png'), output = join(dir.path, 'sprite.png'), ico = join(dir.path, 'leaf.ico')
    const data = Buffer.alloc(24*18*4, 255)
    for (let y = 2; y < 16; y++) for (let x = 2; x < 22; x++)
      data.set([x*8, y*10, 35, x < 8 ? 90 : 180], 4*(y*24+x))
    writeFileSync(input, encodePng({ width: 24, height: 18, data }))
    execFileSync(process.execPath, ['scripts/cut_pixel_art.ts', '--mode', 'pixel', '--in', input,
      '--out', output, '--ico', ico])
    const sprite = decodePng(readFileSync(output))
    assert.deepEqual([sprite.width, sprite.height], [128, 128])
    const alpha = new Set<number>()
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const i = 4*(y*128+x), origin = 4*((y-y%2)*128+x-x%2)
      alpha.add(sprite.data[i+3])
      assert.equal(sprite.data.readUInt32LE(i), sprite.data.readUInt32LE(origin))
    }
    assert.deepEqual(alpha, new Set([0, 255]))
    checkIcon(readFileSync(ico))
  } finally { dir.remove() }
})

function pngChunk(type: string, data: number[] | Buffer) {
  const out = Buffer.alloc(data.length + 12)
  out.writeUInt32BE(data.length)
  out.write(type, 4)
  out.set(data, 8)
  out.writeUInt32BE(crc32(out.subarray(4,-4)), out.length-4)
  return out
}

test('decode RGB with all five filters and multiple IDAT chunks', () => {
  const compressed = deflateSync(Buffer.from([
    0, 10,20,30,40,50,60,
    1, 10,20,30,30,30,30,
    2, 0,0,0,0,0,0,
    3, 5,10,15,15,15,15,
    4, 0,0,0,0,0,0,
  ]))
  const input = Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    pngChunk('IHDR',[0,0,0,2, 0,0,0,5, 8,2,0,0,0]),
    pngChunk('IDAT',compressed.subarray(0,4)), pngChunk('IDAT',compressed.subarray(4)), pngChunk('IEND',[]),
  ])
  assert.deepEqual(decodePng(input).data, Buffer.from(Array(5).fill([10,20,30,255,40,50,60,255]).flat()))
  input[41] ^= 1
  assert.throws(() => decodePng(input), /Corrupt/)
})

test('white-border preserves enclosed white, removes exterior and decontaminates gray edges', () => {
  const data = Buffer.alloc(15*15*4,255)
  for (let y=0; y<15; y++) for (let x=0; x<15; x++) {
    const d = Math.max(Math.abs(x-7),Math.abs(y-7))
    const i = 4*(15*y+x)
    if (d===3 || d===4) data.fill(d===3 ? 0 : 160, i, i+3)
  }
  const image = { width:15, height:15, data }
  const cut = whiteBorder(decodePng(encodePng(image)))
  const pixel = (x: number) => [...cut.data.subarray(4*(105+x),4*(106+x))]
  assert.deepEqual(pixel(0),[0,0,0,0])
  assert.deepEqual(pixel(3),[65,65,65,128])
  assert.deepEqual(pixel(4),[0,0,0,255])
  assert.deepEqual(pixel(7),[255,255,255,255])
  assert.deepEqual(decodePng(encodePng(cut)),cut)
  assert.equal(trim(cut).width,11)
  const small = downsample({ width:2,height:1,data:Buffer.from([255,255,255,0, 10,20,30,255]) },1)
  assert.deepEqual([...small.data],[10,20,30,128])
})

test('white-border cuts 40px enclosed paper but keeps smaller and shaded highlights', () => {
  const width = 36, height = 16
  const data = Buffer.alloc(width*height*4, Buffer.from([15,15,15,255]))
  for (let i = 0; i < 40; i++) {
    const k = 4 * ((4 + Math.floor(i/8))*width + 3 + i%8)
    data.set([252,246,249,255], k)
    if (i < 39) data.set([255,255,255,255], k+44)
    data.set([254,247,249,255], k+88)
  }
  const cut = whiteBorder({width,height,data})
  const alpha = (x: number) => cut.data[4*(width*5+x)+3]
  assert.deepEqual([alpha(5),alpha(16),alpha(27)], [0,255,255])
})

test('black-vortex cuts out the center, preserves the ring and fades at the rim', () => {
  const data = Buffer.alloc(101*101*4,Buffer.from([240,0,130,255]))
  const result = blackVortex({width:101,height:101,data})
  const alpha = (r: number) => result.data[4*(50*101+50+r)+3]
  assert.equal(alpha(12),0)
  assert.ok(alpha(17)>0 && alpha(17)<alpha(25))
  assert.ok(alpha(25)>220)
  assert.ok(alpha(49)<alpha(47) && alpha(47)<alpha(25))
  assert.equal(result.data[3],0)
})

test('all three cutter CLI modes write readable RGBA files at the requested size', () => {
  const dir = mkdtempDisposableSync(join(tmpdir(),'mamizou-cut-'))
  try {
    const input = join(dir.path,'raw.png'), output = join(dir.path,'art','cut.png')
    writeFileSync(input,encodePng({width:32,height:18,data:Buffer.alloc(32*18*4,128)}))
    for (const mode of ['white-border','black-vortex','backdrop']) {
      const options = mode === 'backdrop' ? ['--max-width','16'] : ['--max-size','16']
      if (mode === 'white-border') options.push('--trim')
      execFileSync(process.execPath,['scripts/cut_skin_pngs.ts','--mode',mode,'--in',input,'--out',output,...options])
      const image = decodePng(readFileSync(output))
      assert.equal(image.width,16)
      if (mode === 'backdrop') {
        assert.equal(image.height,9)
        assert.equal(image.data[3],255)
      }
    }
  } finally { dir.remove() }
})

const builtins = ['minimal', 'geidontei']
if (existsSync(new URL('../web/astra/skins/hell-bar/skin.json', import.meta.url))) builtins.push('hell-bar')

test('built-in manifests validate and localize lives and coins', async () => {
  for (const id of builtins) {
    const manifest = JSON.parse(readFileSync(new URL('../web/astra/skins/'+id+'/skin.json',import.meta.url),'utf8'))
    assert.ok(validManifest(manifest,id))
    assert.equal(manifest.baseTheme,id)
    if (id === 'minimal') {
      assert.equal(manifest.name, '🍸 极简粉黑')
      assert.equal(manifest.particles, 'vortex')
    }
    if (id === 'geidontei') {
      assert.equal(manifest.particles, 'leaves')
      assert.equal(manifest.cardSpells.DEMON_LIVER, '生薬「国士無双の薬」')
      assert.equal(manifest.cardSpells.STIMULANT, '秘薬「仙香玉兎」')
    }
    assert.equal(skinCopy(manifest).candles,id === 'geidontei' ? '残机' : '蜡烛')
    assert.equal(skinCopy(manifest).coins,id === 'geidontei' ? '小判' : '硬币')
    assert.equal(validManifest({...manifest,id:'../escape'},id),false)
    assert.equal(validManifest({...manifest,particles:'unknown'},id),false)
  }
  assert.deepEqual((await scanSkins()).slice(0,builtins.length).map(s=>s.id),builtins)
})

const cardIds = [
  'INSPECT', 'DOUBLE_DRINK', 'COOL_OFF', 'DEVIL_BLESSING', 'BELL_OF_CONFUSION', 'BREAK_CUP',
  'STIMULANT', 'HEAVEN_HELL', 'VOMIT_KISS', 'RESET_SHOT', 'DEMON_LIVER', 'BAD_DRUNK',
]
const minimalPalette = new Set([0, 0x0b050aff, 0x281020ff, 0x6e2149ff, 0xd84b8aff, 0xf29bc0ff, 0xfbe3eeff])

async function checkSprite(url: string, size: number, minimal: boolean) {
  const file = await skinFile(url)
  assert.ok(file && file.type === 'image/png', url)
  const { width, height, data } = decodePng(readFileSync(file.path))
  assert.deepEqual([width, height], [size, size], url)
  let visible = 0
  const scale = size / 32
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = 4 * (y*size+x)
    const alpha = data[i+3]
    if (alpha !== 0 && alpha !== 255) assert.fail(`${url} partial alpha at ${x},${y}`)
    if (alpha) visible++
    if (minimal) {
      const rgba = data.readUInt32BE(i)
      const origin = 4 * ((y-y%scale)*size + x-x%scale)
      if (rgba !== data.readUInt32BE(origin)) assert.fail(`${url} uneven pixel at ${x},${y}`)
      if (i === origin) assert.ok(minimalPalette.has(rgba), `${url} unexpected colour at ${x},${y}`)
    }
  }
  const minimum = size === 32 ? 100 : size === 64 ? 800 : 5000
  assert.ok(visible > minimum && size*size-visible > minimum, url)
  return data
}

test('mounted pixel skins have complete table, HUD and card art with binary alpha', async () => {
  for (const skin of (await scanSkins()).slice(0, 2)) {
    const minimal = skin.id === 'minimal'
    const base = '/skins/' + skin.id + '/'
    const { cards, ...assets } = skin.assets
    const expected = {
      cupFull: 'cup-full', cupEmpty: 'cup-empty', bottle: 'bottle', coins: 'coins',
      candles: minimal ? 'candles' : 'zanki',
      ...(minimal ? {} : { emblem: 'emblem', backdrop: 'backdrop', oracleOpen: 'oracle-open', oracleClosed: 'oracle-closed' }),
    }
    assert.equal(Object.values(assets).filter(Boolean).length, minimal ? 5 : 9)
    for (const [key, name] of Object.entries(expected)) {
      const url = base + name + '.png'
      assert.equal(assets[key], url)
      if (name === 'backdrop') {
        const file = await skinFile(url)
        assert.ok(file && file.type === 'image/png', url)
        const { width, height, data } = decodePng(readFileSync(file.path))
        assert.deepEqual([width, height], [1344, 756])
        for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) assert.fail(url)
      } else {
        const size = name === 'zanki' || name.startsWith('oracle-') ? 32 : /cup-|bottle/.test(name) ? 512 : 256
        const data = await checkSprite(url, size, minimal)
        if (name === 'emblem') {
          for (const corner of [0, size-1, size*(size-1), size*size-1]) assert.equal(data[4*corner+3], 0)
        }
      }
    }
    const art = new Map<string, Buffer>()
    for (const id of cardIds) {
      const url = base + 'cards/' + id + '.png'
      assert.equal(cards[id], url)
      const native = skin.id === 'geidontei' && ['INSPECT','BREAK_CUP','HEAVEN_HELL'].includes(id)
      art.set(id, await checkSprite(url, native ? 64 : 256, minimal))
    }
    assert.equal(new Set([...art.values()].map(data => crc32(data))).size, cardIds.length)
    for (const [alias, original] of [['ICE_PICK','COOL_OFF'], ['DEAD_DRUNK','BAD_DRUNK']]) {
      const url = base + 'cards/' + alias + '.png'
      // DEAD_DRUNK is added by the HTTP server after catalog discovery.
      if (alias === 'ICE_PICK') assert.equal(cards[alias], url)
      const data = await checkSprite(url, 256, minimal)
      assert.ok(data.equals(art.get(original)!), url)
    }
  }
})

test('optional hell-bar artwork keeps its original aspect ratios and transparency', async () => {
  const skin = (await scanSkins()).find(s => s.id === 'hell-bar')
  if (!skin) return
  const urls = Object.values(skin.assets).filter((v): v is string => typeof v === 'string')
  assert.equal(urls.length, 8)
  for (const url of urls) {
    const file = await skinFile(url)
    assert.ok(file && file.type === 'image/png', url)
    const { width, height, data } = decodePng(readFileSync(file.path))
    const opaque = url.endsWith('/backdrop.png')
    if (opaque) assert.ok(width <= 1600 && width >= 1200)
    else assert.equal(Math.max(width,height), /vortex/.test(url) ? 768 : /cup-|bottle/.test(url) ? 512 : 256)
    let visible = 0, clear = 0
    for (let k=3; k<data.length; k+=4) {
      if (data[k]>80) visible++
      if (!data[k]) clear++
    }
    assert.ok(visible > 5000 && (opaque ? clear === 0 : clear > 5000), url)
  }
})

test('scan resolves only available skin files, automatically discovers sprites and rejects traversal', async () => {
  const dir = mkdtempDisposableSync(join(tmpdir(),'mamizou-skins-'))
  try {
    for (const id of ['z-test','alpha',...builtins]) {
      const folder = join(dir.path,id)
      mkdirSync(join(folder,'cards'),{recursive:true})
      writeFileSync(join(folder,'skin.json'), JSON.stringify({schemaVersion:1,id,name:id,
        assets:{emblem:'art work.jpg',backdrop:'missing.png',coins:'../alpha/art work.jpg'}}))
    }
    const folder = join(dir.path,'alpha')
    for (const f of ['art work.jpg','zanki.png','cup-full.png','cards/ICE_PICK.webp','bad.txt']) writeFileSync(join(folder,f),'')
    const skins = await scanSkins(dir.path)
    assert.deepEqual(skins.map(s=>s.id),[...builtins,'alpha','z-test'])
    const { assets } = skins[builtins.length]
    assert.equal(assets.emblem,'/skins/alpha/art%20work.jpg')
    assert.equal(assets.candles,'/skins/alpha/zanki.png')
    assert.equal(assets.cupFull,'/skins/alpha/cup-full.png')
    assert.equal(assets.cards.ICE_PICK,'/skins/alpha/cards/ICE_PICK.webp')
    assert.equal(assets.cards.INSPECT,null)
    assert.equal(assets.backdrop,null)
    assert.equal(assets.coins,null)
    assert.equal((await skinFile(assets.emblem,dir.path))?.type,'image/jpeg')
    for (const file of ['bad.txt','../hell-bar/skin.json','%2e%2e%5chell-bar%5cskin.json','%2e%2e%2fhell-bar/skin.json'])
      assert.equal(await skinFile('/skins/alpha/'+file,dir.path),null)
  } finally { dir.remove() }
})

const geidontei = JSON.parse(readFileSync(new URL('../web/astra/skins/geidontei/skin.json',import.meta.url),'utf8'))
test('Geidontei uses the same spell map offline and on disk, including unique spells for both legacy aliases', () => {
  const expected = {
    DRINK: '酔符「鬼縛りの術」',
    INSPECT: '視符「ナズーリンペンデュラム」',
    DEVIL_BLESSING: '鬼神「ミッシングパープルパワー」',
    DOUBLE_DRINK: '「三歩必殺」',
    BELL_OF_CONFUSION: '月眼「月兎遠隔催眠術」',
    COOL_OFF: '氷符「アイシクルフォール」',
    ICE_PICK: '寒符「リンガリングコールド」',
    BREAK_CUP: '神槍「スピア・ザ・グングニル」',
    HEAVEN_HELL: '審判「ラストジャッジメント」',
    STIMULANT: '秘薬「仙香玉兎」',
    DEMON_LIVER: '生薬「国士無双の薬」',
    BAD_DRUNK: '狂夢「風狂の夢（ドリームワールド）」',
    DEAD_DRUNK: '死符「ギャストリドリーム」',
    RESET_SHOT: '七変化「狸の化け学校」',
    VOMIT_KISS: '毒符「メランコリックポイズン」',
  }
  assert.deepEqual(geidontei.cardSpells,expected)
  const fallback = [skins.get('geidontei').spells, skins.get('geidontei').cardSpells]
  assert.deepEqual(fallback,[geidontei.spells,expected])
  const names = [...Object.values(geidontei.spells), ...Object.values(geidontei.cardSpells)]
  assert.equal(new Set(names).size,names.length)
  for (const cardSpells of [null,[],{INSPECT:3},{DRINK:null}])
    assert.equal(validManifest({...geidontei,cardSpells},'geidontei'),false)
})

test('Astra copy defaults, nested overrides and Oracle tips work without HTTP', () => {
  const defaults = JSON.parse(readFileSync(new URL('../web/astra/locales/zh-CN.json', import.meta.url), 'utf8'))
  const minimal = skins.get('minimal')
  assert.equal(minimal.name, '🍸 极简粉黑')
  assert.equal(defaults.oracleLabel, '透视')
  assert.equal(defaults.retreat.last_candle, '0.5noSL')
  assert.equal(skinCopy(skins.get('geidontei')).oracleTip, '提前读出酒杯度数。')
  if (skins.has('hell-bar')) assert.equal(skinCopy(skins.get('hell-bar')).oracleTip, '提前查看酒杯度数。')
  assert.equal(defaults.retreatHints.last_candle, '必败时撤退，最后一条命时下一步可能暴毙也撤退。')
  assert.deepEqual(skinCopy(skins.get('geidontei')).retreatHints, defaults.retreatHints)
  if (skins.has('hell-bar')) assert.deepEqual(skinCopy(skins.get('hell-bar')).retreatHints, defaults.retreatHints)
  assert.equal(skinCopy(minimal).oracleTip, '提前查看酒杯度数。')
  assert.equal(skinCopy(skins.get('geidontei')).oracleLabel, '读心')
  if (skins.has('hell-bar')) assert.equal(skinCopy(skins.get('hell-bar')).oracleLabel, '透视')
  const copy = skinCopy({ copy: { modeTips: { campaign: 'test' }, effects: { inspect: 'Cup ${cup}' } } })
  assert.equal(copy.modeTips.campaign, 'test')
  assert.equal(copy.modeTips.SHOWTIME, defaults.modeTips.SHOWTIME)
  assert.equal(t('effects.inspect', { cup: 3 }, copy), 'Cup 3')
  assert.equal(t('effects.inspect', { cup: 3 }), '查看 3 号杯')
  assert.equal(validManifest({ ...minimal, copy: { modeTips: { campaign: false } } }, 'minimal'), false)
  const html = readFileSync(new URL('../web/astra/index.html', import.meta.url), 'utf8')
  assert.doesNotMatch(html, /id="unfair"|非公平/)
})

test('Astra effect lines omit duplicate action names and use prepared cup values and live statuses', () => {
  const state = { player:{drunkenness:4,maxDrunkenness:30}, cups:[{knownValue:null,multiplier:5}],
    remainingPool:[2,25], hand:[{id:'BAD_DRUNK',level:3},{id:'DEAD_DRUNK'},{id:'DEMON_LIVER',level:2},
      {id:'BAD_DRUNK',level:3,turnsLeft:0},{id:'DEMON_LIVER',level:4,turnsLeft:0}] }
  const line = (skin: object, action: object, prepared = state as object) =>
    effectLine(action, { skin, state, lastAnswer: { state: prepared } })
  const drink = {type:'DRINK',cupIndex:0}
  for (const id of ['minimal','hell-bar']) {
    assert.equal(line({id},drink,{...state,remainingPool:[]}), '未知酒杯（当前醉意 4/30）')
    assert.equal(line({id},drink),'醉意 4 → 16 ~ 105（上限 30）')
    assert.equal(line({id},{type:'PLAY_CARD',cardId:'INSPECT',targets:[0]}),'查看 1 号杯')
    const upgraded = { ...state, hand: [{ id: 'INSPECT', level: 3 }] }
    assert.equal(effectLine({ type:'PLAY_CARD', cardId:'INSPECT', targets:[0] }, { skin:{id}, state:upgraded }),
      '查看 1 号杯（60% 额外多看 1 杯）')
    assert.equal(line({id},drink,{...state,cups:[{knownValue:-3}]}),'醉意 4 → 1（上限 30）')
  }
  assert.equal(line({id:'geidontei'},drink,{...state,cups:[{knownValue:8}]}),'酔符「鬼縛りの術」：醉意 4 → 14（上限 30）')
})

test('Geidontei native cards keep clear margins and distinct material colours', async () => {
  for (const [id, inks] of Object.entries({
    INSPECT: [0xe8f6ff,0xb8dcf5,0x7eb0d9,0x4b82b3,0x1b2838],
    BREAK_CUP: [0xffffff,0xff7eb6,0xff2a6d,0xd90b2c,0x7a051a],
    HEAVEN_HELL: [0xddd6b8,0xbeb592,0x968c6b,0x332e22,0x262118],
  })) {
    const data = await checkSprite('/skins/geidontei/cards/'+id+'.png',64,false)
    const colors = new Set<number>()
    for (let y=0;y<64;y++) for (let x=0;x<64;x++) {
      const k=4*(y*64+x)
      if (x<3 || x>=61 || y<3 || y>=61) assert.equal(data[k+3],0,id)
      if (data[k+3]) colors.add(data.readUInt32BE(k)>>>8)
    }
    for (const ink of inks) assert.ok(colors.has(ink),id+' #'+ink.toString(16))
  }
})

test('Geidontei life star has a symmetric mask and a six-colour rose palette', () => {
  const { data, width, height } = decodePng(readFileSync(new URL('../web/astra/skins/geidontei/zanki.png', import.meta.url)))
  const colours = new Set<number>()
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = 4 * (width*y + x)
    assert.equal(data[i+3], data[4 * (width*y + width-1-x) + 3])
    if (data[i+3]) colours.add(data.readUInt32BE(i) >>> 8)
  }
  assert.deepEqual(colours, new Set([0x6b0c3a, 0x8c104b, 0xff2e88, 0xff5ca8, 0xff94c8, 0xfff0f7]))
})

test('both Geidontei eyes occupy the same circular silhouette', async () => {
  for (const name of ['open','closed']) {
    const data = await checkSprite('/skins/geidontei/oracle-'+name+'.png',32,false)
    for (let y=0;y<32;y++) for (let x=0;x<32;x++)
      assert.equal(data[4*(y*32+x)+3],Math.hypot(x-15.5,y-15.5)<=15 ? 255 : 0)
  }
})
