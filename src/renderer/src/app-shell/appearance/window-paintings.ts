export const windowPaintingChanges = new EventTarget()

let pendingSync: Promise<boolean> | undefined

export function syncWindowPaintings(): Promise<boolean> {
  pendingSync ??= bakeMissingPaintings().finally(() => {
    pendingSync = undefined
  })
  return pendingSync
}

async function bakeMissingPaintings(): Promise<boolean> {
  const library = window.api?.ui?.windowPaintings
  if (!library) {
    return true
  }

  let success = true
  let changed = false
  for (const name of await library.pending()) {
    try {
      const bytes = await library.readOriginal(name)
      if (!bytes) {
        continue
      }
      const image = await createImageBitmap(new Blob([Uint8Array.from(bytes)]))
      try {
        const width = Math.min(2560, image.width)
        const height = Math.max(1, Math.round((image.height * width) / image.width))
        const canvas = new OffscreenCanvas(width, height)
        const context = canvas.getContext('2d', { alpha: false })
        if (!context) {
          throw new Error('Cannot create painting canvas')
        }
        // Sharp centre, blur grows toward the edges (radial, follows the image's ellipse).
        context.filter = 'brightness(0.72)'
        context.drawImage(image, 0, 0, width, height)
        const edge = new OffscreenCanvas(width, height)
        const soft = edge.getContext('2d')
        if (!soft) {
          throw new Error('Cannot create painting canvas')
        }
        soft.filter = 'blur(10px) brightness(0.72)'
        soft.drawImage(image, 0, 0, width, height)
        soft.filter = 'none'
        soft.globalCompositeOperation = 'destination-in'
        soft.setTransform(width / 2, 0, 0, height / 2, width / 2, height / 2)
        const fade = soft.createRadialGradient(0, 0, 0, 0, 0, Math.SQRT2)
        fade.addColorStop(0.35, 'rgba(0,0,0,0)')
        fade.addColorStop(0.95, 'rgba(0,0,0,1)')
        soft.fillStyle = fade
        soft.fillRect(-1.5, -1.5, 3, 3)
        context.drawImage(edge, 0, 0)
        const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.84 })
        changed = (await library.write(name, await jpeg.arrayBuffer())) || changed
      } finally {
        image.close()
      }
    } catch (error) {
      success = false
      console.warn('[painted background] Unable to bake image', name, error)
    }
  }
  if (changed) {
    windowPaintingChanges.dispatchEvent(new Event('change'))
  }
  return success
}
