import Foundation
import os

// Bounded, local, event-only diagnostics. No health metrics or account data.
enum SessionDiag {
  private static let logger = Logger(
    subsystem: "com.khangcao.buildto30", category: "SessionRuntime")
  private static let queue = DispatchQueue(label: "com.khangcao.buildto30.diagnostics")
  private static var lines: [String]?

  static func log(_ message: String) {
    logger.log("\(message, privacy: .public)")
    let timestamp = ISO8601DateFormatter().string(from: Date())
    queue.async {
      guard
        let url = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
          .appendingPathComponent("session-runtime-diagnostics.log")
      else { return }
      if lines == nil {
        lines =
          (try? String(contentsOf: url, encoding: .utf8))?
          .split(separator: "\n").suffix(511).map(String.init) ?? []
      }
      lines?.append("\(timestamp) \(message)")
      lines = Array((lines ?? []).suffix(512))
      guard let data = lines?.joined(separator: "\n").appending("\n").data(using: .utf8) else {
        return
      }
      do {
        try data.write(
          to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
      } catch {
        logger.error(
          "Diagnostic file write failed: \(error.localizedDescription, privacy: .public)")
      }
    }
  }
}
