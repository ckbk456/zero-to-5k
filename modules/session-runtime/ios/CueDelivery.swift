import Foundation

// Main-thread state. Scheduling a cue is distinct from starting/completing playback.
// Tokens reject callbacks and retries from a paused, replaced, or ended cue.
struct CueDelivery {
  enum Phase: String { case idle, scheduled, primary, systemSound, completed, failed, cancelled }
  private(set) var token = 0
  private(set) var phase: Phase = .idle
  private(set) var word = ""
  private(set) var deadlineMs: Double = 0

  var pending: Bool { phase == .scheduled || phase == .primary || phase == .systemSound }

  mutating func schedule(_ word: String, atMs: Double) -> Int {
    token += 1
    self.word = word
    deadlineMs = atMs + 2000
    phase = .scheduled
    return token
  }

  func canAttempt(_ token: Int, nowMs: Double) -> Bool {
    self.token == token && phase == .scheduled && nowMs <= deadlineMs
  }

  mutating func start(_ token: Int, nowMs: Double, systemSound: Bool) -> Bool {
    guard canAttempt(token, nowMs: nowMs) else { return false }
    phase = systemSound ? .systemSound : .primary
    return true
  }

  mutating func finish(_ token: Int, success: Bool) -> Bool {
    guard self.token == token, pending else { return false }
    phase = success ? .completed : .failed
    return true
  }

  mutating func cancel() {
    token += 1
    phase = .cancelled
  }
}
