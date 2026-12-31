// Deterministic vector artwork for the app icon; no external assets.
// Run: swift scripts/generate-icon.swift assets/images/racewalk-icon.png
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let size = 1024
let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
  bytesPerRow: size * 4, space: CGColorSpaceCreateDeviceRGB(),
  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
context.setFillColor(CGColor(red: 22/255, green: 60/255, blue: 158/255, alpha: 1))
context.fill(CGRect(x: 0, y: 0, width: size, height: size))
context.setStrokeColor(CGColor(gray: 1, alpha: 1))
context.setFillColor(CGColor(gray: 1, alpha: 1))
context.setLineWidth(48)
context.setLineCap(.round)
context.setLineJoin(.round)
// A forward-moving walker with both feet meeting the same ground line.
context.fillEllipse(in: CGRect(x: 514, y: 715, width: 112, height: 112))
func line(_ points: [(Double, Double)]) {
  context.beginPath()
  context.move(to: CGPoint(x: points[0].0, y: points[0].1))
  for point in points.dropFirst() { context.addLine(to: CGPoint(x: point.0, y: point.1)) }
  context.strokePath()
}
line([(530, 660), (465, 490), (675, 245), (744, 245)])
line([(465, 490), (380, 350), (250, 245), (315, 245)])
line([(530, 660), (628, 560), (726, 586)])
line([(530, 660), (435, 596), (350, 644)])
let output = URL(fileURLWithPath: CommandLine.arguments.dropFirst().first ?? "assets/images/racewalk-icon.png")
let destination = CGImageDestinationCreateWithURL(output as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(destination, context.makeImage()!, nil)
guard CGImageDestinationFinalize(destination) else { fatalError("Could not write icon") }
print("Wrote \(output.lastPathComponent)")
