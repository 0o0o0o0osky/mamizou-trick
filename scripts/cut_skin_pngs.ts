import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { crc32, deflateSync, inflateSync } from 'node:zlib'

export type RgbaImage = { width: number, height: number, data: Buffer }
const signature = Buffer.from('89504e470d0a1a0a', 'hex')

function checkSize(width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || width * height > 64 * 1024 * 1024) throw Error('Invalid or oversized PNG')
}

function chunk(type: string, bytes: Buffer) {
  const out = Buffer.alloc(12 + bytes.length)
  out.writeUInt32BE(bytes.length)
  out.write(type, 4, 'ascii')
  bytes.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4)
  return out
}

export function encodePng({ width, height, data }: RgbaImage) {
  checkSize(width, height)
  if (data.length !== width * height * 4) throw Error('Invalid RGBA length')
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 6], 8)
  const stride = width * 4
  const rows = Buffer.alloc((stride + 1) * height)
  // Sub makes long runs of similar pixels cheap for deflate.
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1)
    rows[row] = 1
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x
      rows[row + 1 + x] = data[i] - (x < 4 ? 0 : data[i - 4])
    }
  }
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))])
}

function paeth(a: number, b: number, c: number) {
  const p = a + b - c
  const da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c)
  return da <= db && da <= dc ? a : db <= dc ? b : c
}

export function decodePng(input: Buffer): RgbaImage {
  if (!input.subarray(0, 8).equals(signature)) throw Error('Invalid PNG signature')
  const parts: Buffer[] = []
  let header: Buffer | undefined, transparent: Buffer | undefined, end = false
  for (let p = 8; p + 12 <= input.length;) {
    const n = input.readUInt32BE(p)
    const type = input.toString('ascii', p + 4, p + 8)
    const bytes = input.subarray(p + 8, p + 8 + n)
    if (p + n + 12 > input.length || crc32(input.subarray(p + 4, p + 8 + n)) !== input.readUInt32BE(p + 8 + n))
      throw Error('Corrupt PNG chunk ' + type)
    if (type === 'IHDR') header = bytes
    if (type === 'tRNS') transparent = bytes
    if (type === 'IDAT') parts.push(bytes)
    if (type === 'IEND') { end = true; break }
    p += n + 12
  }
  if (!end || header?.length !== 13 || !parts.length) throw Error('Incomplete PNG')
  const width = header.readUInt32BE(), height = header.readUInt32BE(4)
  checkSize(width, height)
  if (header[8] !== 8 || ![2,6].includes(header[9]) || header[10] || header[11] || header[12] > 1)
    throw Error('Expected an 8-bit RGB or RGBA PNG')
  const channels = header[9] === 2 ? 3 : 4
  const passes = header[12] ? [
    [0,0,8,8], [4,0,8,8], [0,4,4,8], [2,0,4,4], [0,2,2,4], [1,0,2,2], [0,1,1,2],
  ] : [[0,0,1,1]]
  const raw = inflateSync(Buffer.concat(parts), { maxOutputLength: width * height * channels + height * 7 })
  const data = Buffer.alloc(width * height * 4)
  let pos = 0
  for (const [x0,y0,dx,dy] of passes) {
    if (x0 >= width || y0 >= height) continue
    const stride = Math.ceil((width - x0) / dx) * channels
    let prev = Buffer.alloc(stride)
    for (let y = y0; y < height; y += dy) {
      const filter = raw[pos++]
      if (filter > 4 || pos + stride > raw.length) throw Error('Invalid PNG scanline')
      const row = raw.subarray(pos, pos + stride)
      pos += stride
      for (let i = 0; i < stride; i++) {
        const a = i < channels ? 0 : row[i - channels], b = prev[i], c = i < channels ? 0 : prev[i - channels]
        row[i] += filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a+b) >> 1 : paeth(a,b,c)
      }
      for (let x = x0, i = 0; x < width; x += dx, i += channels) {
        const k = 4 * (y * width + x)
        data[k] = row[i]; data[k+1] = row[i+1]; data[k+2] = row[i+2]
        data[k+3] = channels === 4 ? row[i+3] : transparent?.length === 6 &&
          row[i] === transparent.readUInt16BE() && row[i+1] === transparent.readUInt16BE(2) &&
          row[i+2] === transparent.readUInt16BE(4) ? 0 : 255
      }
      prev = row
    }
  }
  if (pos !== raw.length) throw Error('Unexpected PNG scanline data')
  return { width, height, data }
}

const clamp = (v: number) => Math.max(0, Math.min(1, v))
const byte = (v: number) => Math.round(255 * clamp(v / 255))

export function whiteBorder({ width, height, data: src }: RgbaImage): RgbaImage {
  const data = Buffer.from(src)
  const n = width * height, queue = new Uint32Array(n), seen = new Uint8Array(n)
  let head = 0, tail = 0
  function visit(i: number, ring = 0, parent = 0) {
    if (seen[i]) return
    const k = 4*i, r = src[k], g = src[k+1], b = src[k+2]
    const min = Math.min(r,g,b), chroma = Math.max(r,g,b) - min
    const white = min > 215 && chroma < 26
    if (ring === -1) {
      // Enclosed paper uses a stricter mask than the exterior wash.
      if (!src[k+3] || min < 246 || chroma > 6) return
    } else if (!ring) {
      if (src[k+3] && !white) return
      data.fill(0, k, k+4)
    } else {
      // Only walk neutral edge grays. Never cross an ink line or continue
      // from a darker gray into a brighter interior highlight.
      const lum = .2126*r + .7152*g + .0722*b
      const inner = seen[parent] === 2
      if ((inner ? chroma > 12 : white || chroma > 55) || lum <= 70 || lum >= 250) return
      const p = 4*parent
      if (ring > 1 && lum > .2126*src[p] + .7152*src[p+1] + .0722*src[p+2]) return
      const alpha = clamp((250 - lum) / 180)
      data[k+3] = byte(src[k+3] * alpha)
      for (let j = k; j < k+3; j++) data[j] = byte((src[j] - 255 * (1-alpha)) / alpha)
    }
    seen[i] = ring === -1 || (ring > 0 && seen[parent] === 2) ? 2 : 1
    queue[tail++] = i
  }
  for (let x = 0; x < width; x++) { visit(x); visit(n - width + x) }
  for (let y = 0; y < n; y += width) { visit(y); visit(y + width - 1) }
  function expand(i: number, ring: number) {
    const x = i % width
    if (x) visit(i-1, ring, i)
    if (x+1 < width) visit(i+1, ring, i)
    if (i >= width) visit(i-width, ring, i)
    if (i+width < n) visit(i+width, ring, i)
  }
  while (head < tail) expand(queue[head++], 0)
  // Reuse the queue for each four-connected island. An ink outline distinguishes
  // paper from the bright core of a shaded reflection on a glass rim.
  function inkBoundary(start: number) {
    let edges = 0, ink = 0
    for (let j = start; j < tail; j++) {
      const a = queue[j]
      for (const step of [-1, 1, -width, width]) {
        if (seen[a+step]) continue
        edges++
        for (let dist = 1; dist <= 6; dist++) {
          const i = a+step*dist
          if (i < 0 || i >= n || (Math.abs(step) === 1 && Math.floor(i/width) !== Math.floor(a/width))) break
          const k = 4*i
          if (Math.max(src[k],src[k+1],src[k+2]) < 130) { ink++; break }
        }
      }
    }
    return ink * 2 >= edges
  }
  let exterior = tail
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue
    visit(i, -1)
    while (head < tail) expand(queue[head++], -1)
    if (tail - exterior >= 40 && inkBoundary(exterior)) {
      for (let j = exterior; j < tail; j++) data.fill(0, 4*queue[j], 4*queue[j]+4)
      exterior = tail
    }
    head = tail = exterior
  }
  head = 0
  for (let ring = 1; ring <= 3; ring++) {
    const stop = tail
    while (head < stop) expand(queue[head++], ring)
  }
  return { width, height, data }
}

function smooth(v: number) {
  const t = clamp(v)
  return t*t*(3-2*t)
}

export function blackVortex({ width, height, data: src }: RgbaImage): RgbaImage {
  const data = Buffer.from(src)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const r = Math.hypot((2*x+1-width)/width, (2*y+1-height)/height)
    const mask = smooth((r-.26)/.18) * smooth((1-r)/.08)
    const i = 4*(y*width+x)
    const peak = Math.max(src[i],src[i+1],src[i+2]) / 255
    // Lift faint ink without turning black paper into an opaque disk.
    const opacity = smooth(peak*48) * (.42 + .56 * Math.sqrt(peak))
    data[i+3] = byte(src[i+3] * mask * opacity)
    if (opacity) for (let j=i; j<i+3; j++) data[j] = byte(src[j] / opacity)
  }
  return { width, height, data }
}

export function trim({ width, height, data }: RgbaImage): RgbaImage {
  let left = width, top = height, right = -1, bottom = -1
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) if (data[4*(y*width+x)+3]) {
    left = Math.min(x,left); right = Math.max(x,right)
    top = Math.min(y,top); bottom = Math.max(y,bottom)
  }
  if (right < 0) return { width: 1, height: 1, data: Buffer.alloc(4) }
  const w = right-left+1, h = bottom-top+1, pad = Math.ceil(Math.max(w,h)*.06)
  const outWidth = w+2*pad, outHeight = h+2*pad
  const out = Buffer.alloc(4*outWidth*outHeight)
  for (let y=0; y<h; y++) {
    const start = 4*((top+y)*width + left)
    data.copy(out, 4*((y+pad)*outWidth+pad), start, start+w*4)
  }
  return { width: outWidth, height: outHeight, data: out }
}

// Integrate each output pixel's footprint with premultiplied alpha.
export function downsample(image: RgbaImage, limit: number, widthOnly = false): RgbaImage {
  const { width: w, height: h, data: src } = image
  const scale = limit / (widthOnly ? w : Math.max(w,h))
  if (scale >= 1) return image
  const width = Math.max(1, Math.round(w*scale)), height = Math.max(1, Math.round(h*scale))
  const data = Buffer.alloc(4*width*height)
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const x0=x*w/width, x1=(x+1)*w/width, y0=y*h/height, y1=(y+1)*h/height
    let r=0, g=0, b=0, a=0
    for (let sy=Math.floor(y0); sy<y1; sy++) for (let sx=Math.floor(x0); sx<x1; sx++) {
      const i = 4*(sy*w+sx)
      const weight = (Math.min(sx+1,x1)-Math.max(sx,x0)) * (Math.min(sy+1,y1)-Math.max(sy,y0)) * src[i+3]
      r += weight*src[i]; g += weight*src[i+1]; b += weight*src[i+2]; a += weight
    }
    const i=4*(y*width+x)
    if (a) {
      data[i]=byte(r/a); data[i+1]=byte(g/a); data[i+2]=byte(b/a)
      data[i+3]=byte(a/((x1-x0)*(y1-y0)))
    }
  }
  return { width, height, data }
}

function main(args: string[]) {
  const flags = new Map<string,string>()
  for (let i=0; i<args.length; i++) {
    const key = args[i]
    if (key === '--trim') { flags.set(key,'yes'); continue }
    if (!['--mode','--in','--out','--max-size','--max-width'].includes(key) ||
        !args[i+1] || args[i+1].startsWith('--')) throw Error('Invalid option: ' + key)
    flags.set(key, args[++i])
  }
  const mode = flags.get('--mode'), input = flags.get('--in'), output = flags.get('--out')
  if (!mode || !['white-border','black-vortex','backdrop'].includes(mode) || !input || !output)
    throw Error('Usage: node scripts/cut_skin_pngs.ts --mode white-border|black-vortex|backdrop --in raw.png --out skin.png [--trim] [--max-size N | --max-width N]')
  const backdrop = mode === 'backdrop'
  if (flags.has(backdrop ? '--max-size' : '--max-width') || (flags.has('--trim') && mode !== 'white-border'))
    throw Error('Unsupported option for ' + mode)
  const limit = Number(flags.get(backdrop ? '--max-width' : '--max-size') ??
    (backdrop ? 1600 : mode === 'black-vortex' ? 768 : Number.MAX_SAFE_INTEGER))
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error('Expected a positive integer size')
  let image = decodePng(readFileSync(input))
  if (mode === 'white-border') image = whiteBorder(image)
  if (mode === 'black-vortex') image = blackVortex(image)
  if (backdrop) for (let i=3; i<image.data.length; i+=4) image.data[i] = 255
  if (flags.has('--trim')) image = trim(image)
  image = downsample(image, limit, backdrop)
  mkdirSync(dirname(output), { recursive: true })
  writeFileSync(output, encodePng(image))
  console.log(output, image.width + 'x' + image.height)
}

if (import.meta.main) {
  try { main(process.argv.slice(2)) }
  catch (err) { console.error(err instanceof Error ? err.message : err); process.exitCode = 1 }
}
