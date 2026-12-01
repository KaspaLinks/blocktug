// Renders public/og.png (1200 × 630 link preview, ADR 0039). macOS only:
//   swift scripts/og-image.swift src/ui/images/gallery-guide.jpg public/og.png
import AppKit

let W: CGFloat = 1200, H: CGFloat = 630
let args = CommandLine.arguments
let gallery = NSImage(contentsOfFile: args[1])!
let out = args[2]

let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(W), pixelsHigh: Int(H), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

func hex(_ h: UInt32) -> NSColor { NSColor(srgbRed: CGFloat((h >> 16) & 0xff) / 255, green: CGFloat((h >> 8) & 0xff) / 255, blue: CGFloat(h & 0xff) / 255, alpha: 1) }
let bg = hex(0x0b1215), ink = hex(0xe6eef0), mute = hex(0x93a6ad), accent = hex(0x49eacb), line = hex(0x22323a)

bg.setFill(); NSRect(x: 0, y: 0, width: W, height: H).fill()

// Text uses a top-left origin for readability: y measured from the top
func draw(_ s: String, _ x: CGFloat, _ top: CGFloat, _ size: CGFloat, _ weight: NSFont.Weight, _ color: NSColor) -> CGFloat {
  let font = NSFont.systemFont(ofSize: size, weight: weight)
  let a = NSAttributedString(string: s, attributes: [.font: font, .foregroundColor: color])
  let sz = a.size()
  a.draw(at: NSPoint(x: x, y: H - top - sz.height))
  return sz.width
}

let kasW = draw("Kas", 64, 60, 64, .heavy, ink)
_ = draw("Games", 64 + kasW, 60, 64, .heavy, accent)
_ = draw("Feel 10 blocks", 64, 168, 46, .bold, ink)
_ = draw("per second.", 64, 222, 46, .bold, ink)
_ = draw("Tug of War · Shooting Gallery", 64, 312, 28, .semibold, accent)
_ = draw("Every pull and every shot is a", 64, 362, 26, .regular, mute)
_ = draw("real Kaspa transaction, in a", 64, 396, 26, .regular, mute)
_ = draw("block in under a second.", 64, 430, 26, .regular, mute)
line.setFill(); NSRect(x: 64, y: H - 532, width: W - 128, height: 2).fill()
_ = draw("kasgames.kaspalinks.com", 64, 552, 30, .bold, accent)
_ = draw("from the Kaspa Links family", W - 64 - 330, 556, 24, .regular, mute)

// Shooting Gallery screenshot at its native size, rounded corners
// Without the counter's bottom line (it still shows an old label)
let srcH: CGFloat = gallery.size.height * 0.86
let imgH: CGFloat = 560 * srcH / gallery.size.width
let imgRect = NSRect(x: W - 64 - 560, y: H - 96 - imgH, width: 560, height: imgH)
let clip = NSBezierPath(roundedRect: imgRect, xRadius: 18, yRadius: 18)
NSGraphicsContext.saveGraphicsState()
clip.addClip()
gallery.draw(in: imgRect, from: NSRect(x: 0, y: gallery.size.height - srcH, width: gallery.size.width, height: srcH), operation: .sourceOver, fraction: 1)
NSGraphicsContext.restoreGraphicsState()
line.setStroke(); clip.lineWidth = 2; clip.stroke()

NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
print("ok")
