import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { decodePng, encodePng, whiteBorder, trim, type RgbaImage } from './cut_skin_pngs.ts'

function readImage(path: string) {
  const bytes = readFileSync(path)
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return decodePng(bytes)
  const png = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Drawing
    $bitmap = [System.Drawing.Bitmap]::new($env:PIXEL_INPUT)
    try {
      $stream = [System.IO.MemoryStream]::new()
      $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
      $stream.Position = 0
      $stream.CopyTo([Console]::OpenStandardOutput())
    } finally { $bitmap.Dispose() }
  `], { env: { ...process.env, PIXEL_INPUT: resolve(path) }, windowsHide: true, maxBuffer: 128 << 20 })
  return decodePng(png)
}

function snap({ width, height, data }: RgbaImage, grid: number) {
  // Replace trim's symmetric padding with a two-source-pixel square margin.
  let pad = Math.min(width, height)
  for (let i = 0; i < width * height; i++) {
    if (data[4*i+3]) pad = Math.min(pad, i % width, Math.floor(i / width))
  }
  const side = Math.max(width, height) - 2*pad + 4
  const center = (cell: number, length: number) =>
    Math.floor((length - side) / 2 + (cell + .5) * side / grid)
  const out = Buffer.alloc(grid * grid * 4)
  for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) {
    const sx = center(x, width), sy = center(y, height)
    if (sx < 0 || sx >= width || sy < 0 || sy >= height) continue
    const src = 4*(sy*width + sx), dest = 4*(y*grid + x)
    if (data[src+3] < 110) continue
    data.copy(out, dest, src, src+3)
    out[dest+3] = 255
  }
  return { width: grid, height: grid, data: out }
}

function enlarge(image: RgbaImage, factor: number) {
  if (factor === 1) return image
  const size = image.width * factor, data = Buffer.alloc(size * size * 4)
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const src = 4*(y*image.width + x)
    for (let dy = 0; dy < factor; dy++) {
      const start = 4*((y*factor + dy)*size + x*factor)
      data.fill(image.data.subarray(src, src+4), start, start + 4*factor)
    }
  }
  return { width: size, height: size, data }
}

function icon(source: RgbaImage, grid: number) {
  const sizes = [16, 32, 48, 256]
  const directory = Buffer.alloc(6 + sizes.length*16)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(sizes.length, 4)
  let offset = directory.length
  const frames = sizes.map((size, i) => {
    // Resample from the source when the requested grid doesn't divide the frame.
    let factor = Math.ceil(size / grid)
    while (size % factor !== 0) factor++
    const png = encodePng(enlarge(snap(source, size / factor), factor))
    const entry = 6 + i*16
    directory[entry] = directory[entry+1] = size % 256
    directory.writeUInt16LE(1, entry+4)
    directory.writeUInt16LE(32, entry+6)
    directory.writeUInt32LE(png.length, entry+8)
    directory.writeUInt32LE(offset, entry+12)
    offset += png.length
    return png
  })
  return Buffer.concat([directory, ...frames])
}

function save(path: string, bytes: Buffer) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, bytes)
}

if (import.meta.main) {
  const string = { type: 'string' } as const
  const { values } = parseArgs({ options: {
    mode: string, in: string, out: string, grid: string, upscale: string, scale: string, ico: string
  } })
  if (values.mode !== 'pixel' || !values.in || !values.out)
    throw new Error('Expected --mode pixel --in FILE --out PNG [--grid 64] [--upscale 2] [--ico FILE]')
  const grid = Number(values.grid ?? 64), scale = Number(values.upscale ?? values.scale ?? 2)
  if (![grid, scale].every(n => Number.isInteger(n) && n > 0) || grid*scale > 4096)
    throw new Error('Use positive integer grid and scale with output size at most 4096')
  const source = trim(whiteBorder(readImage(values.in)))
  save(values.out, encodePng(enlarge(snap(source, grid), scale)))
  if (values.ico) save(values.ico, icon(source, grid))
}
