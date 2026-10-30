import Foundation

@main
struct CueDeliveryTests {
  static func main() {
    var cue = CueDelivery()
    let first = cue.schedule("Walk", atMs: 540_000)
    // The on-device failure: activation throws before playback starts. The cue
    // must remain eligible for fallback without a successful audio activation.
    assert(cue.canAttempt(first, nowMs: 540_006))
    assert(cue.start(first, nowMs: 540_006, systemSound: true))
    assert(!cue.start(first, nowMs: 540_007, systemSound: true))
    assert(!cue.start(first, nowMs: 540_007, systemSound: false))
    assert(cue.finish(first, success: true))
    assert(!cue.finish(first, success: true))

    let next = cue.schedule("Race walk", atMs: 630_000)
    assert(!cue.finish(first, success: false))
    assert(cue.phase == .scheduled)
    cue.cancel()  // pause/end invalidates retries and delayed system-sound words
    assert(!cue.canAttempt(next, nowMs: 630_250))
    assert(!cue.start(next, nowMs: 630_250, systemSound: true))
    assert(!cue.finish(next, success: true))

    let late = cue.schedule("Walk", atMs: 870_000)
    assert(!cue.canAttempt(late, nowMs: 872_001))
    assert(!cue.start(late, nowMs: 872_001, systemSound: true))
    assert(cue.finish(late, success: false))
    assert(cue.phase == .failed)

    let done = cue.schedule("Done", atMs: 1_830_000)
    assert(cue.pending)  // must retain background execution through final audio
    assert(cue.start(done, nowMs: 1_830_250, systemSound: false))
    assert(cue.pending)
    assert(!cue.start(done, nowMs: 1_830_500, systemSound: true))
    assert(cue.finish(done, success: true))
    assert(!cue.pending)
    print(
      "Cue delivery: activation-denied fallback, deduplication, stale callbacks, cancellation, deadlines, final cue passed"
    )
  }
}
