import { Quaternion, Vector3, type Camera } from 'three'

// Draw only when orientation changes. The camera-space Z coordinate
// distinguishes the positive (labelled) and negative (faint) poles.
export function compass(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  const last = new Quaternion(0, 0, 0, 0)
  const axes = [
    ['X', '#ff927d'],
    ['Y', '#68dfae'],
    ['Z', '#75baff'],
  ]
  return (camera: Camera) => {
    if (last.equals(camera.quaternion)) return
    last.copy(camera.quaternion)
    const q = last.clone().invert()
    ctx.setTransform(2, 0, 0, 2, 48 * 2, 48 * 2)
    ctx.clearRect(-48, -48, 96, 96)
    ctx.font = 'bold 11px Segoe UI'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const poles = axes.flatMap(([label, color], k) =>
      [1, -1].map((sign) => ({
        label,
        color,
        sign,
        v: new Vector3().setComponent(k, sign).applyQuaternion(q),
      })),
    )
    for (const { v, sign, color, label } of poles.sort((a, b) => a.v.z - b.v.z)) {
      const x = 31 * v.x,
        y = -31 * v.y
      if (sign < 0 && Math.hypot(x, y) < 9) continue
      ctx.globalAlpha = sign < 0 ? 0.32 : 1
      ctx.strokeStyle = ctx.fillStyle = color
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(x, y)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x, y, sign > 0 ? 9 : 3, 0, Math.PI * 2)
      ctx.fill()
      if (sign > 0) {
        ctx.fillStyle = '#0c1823'
        ctx.fillText(label, x, y + 0.5)
      }
    }
    ctx.globalAlpha = 1
  }
}
