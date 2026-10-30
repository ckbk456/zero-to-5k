import AVFoundation
import AudioToolbox
import CallKit
import Foundation
import HealthKit
import UIKit
import os

struct Cue {
  let atMs: Double
  let text: String
}

struct Segment {
  let label: String
  let durationMs: Double
}

// Owns session time and cues. Elapsed time comes from a monotonic clock that
// keeps counting while the device sleeps, minus paused time; ticks only decide
// when to check it.
final class SessionEngine: NSObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate,
  CXCallObserverDelegate
{
  static let shared = SessionEngine()

  var onChange: (([String: Any]) -> Void)?

  private(set) var status = "idle"
  private var sessionKey: String?
  private var segments: [Segment] = []
  private var cues: [Cue] = []
  private var speech = true
  private var vibration = true
  private var totalMs: Double = 0
  private var startedAt: Double = 0
  private var pausedTotal: Double = 0
  private var pausedAt: Double?
  private var pausedBy: String?
  private var lastScheduledCue = -1
  private var delivery = CueDelivery()
  private var finishing = false
  private var lastTickAt: Double?
  private var startupCompletion: ((Result<[String: Any], Error>) -> Void)?
  private var startupTimeout: DispatchWorkItem?
  private var backgroundError: String?
  private var cueWarning: String?
  private var finalElapsed: Double?
  private var backgroundCapable = false

  private var timer: DispatchSourceTimer?
  private let synthesizer = AVSpeechSynthesizer()
  private var chime: AVAudioPlayer?
  private var pendingWord: String?
  private var activeUtterance: AVSpeechUtterance?
  private var audioTimeout: DispatchWorkItem?
  // Keep mixing between cues while iOS allows it. Inactivity is expected:
  // the prepared system-sound path must work independently of activation.
  private var holdAudio = false
  private var audioActive = false
  private var preparedChime: AVAudioPlayer?
  private var cueSounds: [String: SystemSoundID] = [:]
  private var chimeSound: SystemSoundID = 0
  private var playingSystemSound: SystemSoundID?
  private let callObserver = CXCallObserver()
  private let healthStore = HKHealthStore()
  // A WorkoutKeeper on iOS 26+, where iPhone workout sessions exist.
  private var keeper: AnyObject?
  private var backgroundGeneration = UUID()

  override init() {
    super.init()
    synthesizer.delegate = self
    synthesizer.usesApplicationAudioSession = true
    callObserver.setDelegate(self, queue: .main)
    NotificationCenter.default.addObserver(
      self, selector: #selector(didEnterBackground),
      name: UIApplication.didEnterBackgroundNotification, object: nil)
    let center = NotificationCenter.default
    let watched: [(Notification.Name, String)] = [
      (UIApplication.willEnterForegroundNotification, "willEnterForeground"),
      (UIApplication.protectedDataWillBecomeUnavailableNotification, "deviceLocking"),
      (UIApplication.protectedDataDidBecomeAvailableNotification, "deviceUnlocked"),
    ]
    for (name, label) in watched {
      center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
        SessionDiag.log("\(label) status=\(self?.status ?? "?")")
      }
    }
    center.addObserver(
      forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
    ) { note in
      let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt ?? 99
      SessionDiag.log("audio interruption type=\(type)")
      if type == AVAudioSession.InterruptionType.began.rawValue { self.audioActive = false }
    }
    if #available(iOS 27.0, *) {
      center.addObserver(
        forName: AVAudioSession.didBecomeInactiveNotification, object: nil, queue: .main
      ) { _ in
        SessionDiag.log("audio session became inactive (iOS 27 notification)")
        self.audioActive = false
      }
      center.addObserver(
        forName: AVAudioSession.didBecomeActiveNotification, object: nil, queue: .main
      ) { _ in SessionDiag.log("audio session became active (iOS 27 notification)") }
    }
    center.addObserver(
      forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main
    ) { _ in
      SessionDiag.log("media services were reset")
      self.audioActive = false
      self.preparedChime = nil
    }
    SessionDiag.log("engine init appState=\(UIApplication.shared.applicationState.rawValue)")
  }

  private static func now() -> Double {
    Double(clock_gettime_nsec_np(CLOCK_MONOTONIC)) / 1_000_000
  }

  // MARK: Background capability

  func prepare(completion: @escaping (Bool) -> Void) {
    guard #available(iOS 26.0, *), HKHealthStore.isHealthDataAvailable() else {
      completion(false)
      return
    }
    let workoutType = HKObjectType.workoutType()
    healthStore.requestAuthorization(toShare: [workoutType], read: []) { _, _ in
      DispatchQueue.main.async {
        completion(self.healthStore.authorizationStatus(for: workoutType) == .sharingAuthorized)
      }
    }
  }

  private func beginBackground() {
    let generation = UUID()
    backgroundGeneration = generation
    backgroundCapable = false
    UIApplication.shared.isIdleTimerDisabled = true
    guard #available(iOS 26.0, *), HKHealthStore.isHealthDataAvailable(),
      healthStore.authorizationStatus(for: HKObjectType.workoutType()) == .sharingAuthorized
    else {
      finishStartup(
        capable: false,
        reason: "Allow workout access in Health to use screen-off cues on iOS 26 or later.")
      return
    }
    let timeout = DispatchWorkItem { [weak self] in
      guard let self, self.backgroundGeneration == generation, self.startupCompletion != nil else {
        return
      }
      self.workoutFailed("The workout service did not start in time. Keep this screen open.")
    }
    startupTimeout = timeout
    DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(5), execute: timeout)
    do {
      let workout = try WorkoutKeeper(
        healthStore: healthStore,
        onRunning: { [weak self] in
          guard let self, self.backgroundGeneration == generation else { return }
          self.finishStartup(capable: true)
        },
        onFailure: { [weak self] message in
          guard let self, self.backgroundGeneration == generation else { return }
          self.workoutFailed(message)
        })
      keeper = workout
      workout.start()
    } catch {
      SessionDiag.log("workout init failed: \(error)")
      workoutFailed("Screen-off support could not start. Keep this screen open.")
    }
  }

  private func finishStartup(capable: Bool, reason: String? = nil) {
    guard let completion = startupCompletion else { return }
    startupCompletion = nil
    startupTimeout?.cancel()
    startupTimeout = nil
    backgroundCapable = capable
    backgroundError = reason
    startedAt = Self.now()
    status = "running"
    UIApplication.shared.isIdleTimerDisabled = !capable
    SessionDiag.log(
      "startup confirmed background=\(capable) key=\(sessionKey ?? "none") totalMs=\(totalMs)")
    holdAudioSession()
    startTimer()
    tick()
    emit()
    completion(.success(snapshot()))
  }

  private func endBackground() {
    backgroundGeneration = UUID()
    startupTimeout?.cancel()
    startupTimeout = nil
    if #available(iOS 26.0, *), let workout = keeper as? WorkoutKeeper { workout.end() }
    keeper = nil
    backgroundCapable = false
    UIApplication.shared.isIdleTimerDisabled = false
  }

  private func workoutFailed(_ message: String) {
    SessionDiag.log("workout unavailable: \(message)")
    endBackground()
    backgroundError = message
    if startupCompletion != nil {
      finishStartup(capable: false, reason: message)
      return
    }
    if status == "running" || status == "paused" {
      UIApplication.shared.isIdleTimerDisabled = true
      if UIApplication.shared.applicationState == .background { pause(by: "background") }
    }
    emit()
  }

  private func cancelStartup() {
    guard let completion = startupCompletion else { return }
    startupCompletion = nil
    endBackground()
    sessionKey = nil
    completion(
      .failure(
        NSError(
          domain: "SessionRuntime", code: 2,
          userInfo: [NSLocalizedDescriptionKey: "Keep the app open until the workout starts."])))
  }

  @objc private func didEnterBackground() {
    SessionDiag.log("background status=\(status) capable=\(backgroundCapable)")
    if startupCompletion != nil { cancelStartup() }
    if !backgroundCapable { pause(by: "background") }
  }

  // MARK: Commands

  func start(
    sessionKey: String, segments: [Segment], cues: [Cue], speech: Bool, vibration: Bool,
    completion: @escaping (Result<[String: Any], Error>) -> Void
  ) throws {
    guard status == "idle", startupCompletion == nil else {
      throw NSError(
        domain: "SessionRuntime", code: 1,
        userInfo: [
          NSLocalizedDescriptionKey: "Finish saving the current session before starting another."
        ])
    }
    self.sessionKey = sessionKey
    self.segments = segments
    self.cues = cues.sorted { $0.atMs < $1.atMs }
    self.speech = speech
    self.vibration = vibration
    totalMs = segments.reduce(0) { $0 + $1.durationMs }
    pausedTotal = 0
    pausedAt = nil
    pausedBy = nil
    lastScheduledCue = -1
    finalElapsed = nil
    finishing = false
    lastTickAt = nil
    backgroundError = nil
    cueWarning = nil
    // Register bundled fallback resources before any workout can be locked.
    if speech { prepareSystemSounds() }
    startupCompletion = completion
    beginBackground()
  }

  func pause(by reason: String = "user") {
    guard status == "running" else { return }
    finishing = false
    pausedAt = Self.now()
    pausedBy = reason
    status = "paused"
    SessionDiag.log("pause by=\(reason) elapsed=\(Int(elapsedMs() / 1000))s")
    if #available(iOS 26.0, *), let workout = keeper as? WorkoutKeeper { workout.pause() }
    silence()
    emit()
  }

  func resume() {
    guard status == "paused", let pausedAt else { return }
    // CallKit may have delivered the call event before the user presses Resume.
    guard !callObserver.calls.contains(where: { !$0.hasEnded }) else {
      pausedBy = "call"
      emit()
      return
    }
    pausedTotal += Self.now() - pausedAt
    self.pausedAt = nil
    pausedBy = nil
    status = "running"
    SessionDiag.log("resume elapsed=\(Int(elapsedMs() / 1000))s")
    if #available(iOS 26.0, *), let workout = keeper as? WorkoutKeeper { workout.resume() }
    lastTickAt = nil
    announce("Resuming.", scheduledMs: elapsedMs())
    tick()
    emit()
  }

  // The user ended the session before its planned time.
  func end() {
    cancelStartup()
    guard status == "running" || status == "paused" else { return }
    finalElapsed = elapsedMs()
    status = "ended"
    teardown()
    emit()
  }

  func reset() {
    cancelStartup()
    if status == "running" || status == "paused" { teardown() }
    status = "idle"
    sessionKey = nil
    finalElapsed = nil
    pausedBy = nil
    emit()
  }

  // MARK: Timing

  private func elapsedMs() -> Double {
    if startupCompletion != nil || status == "idle" { return 0 }
    if let finalElapsed { return finalElapsed }
    let reference = pausedAt ?? Self.now()
    return max(0, min(totalMs, reference - startedAt - pausedTotal))
  }

  private func startTimer() {
    timer?.cancel()
    let source = DispatchSource.makeTimerSource(queue: .main)
    source.schedule(deadline: .now() + .milliseconds(250), repeating: .milliseconds(250))
    source.setEventHandler { [weak self] in self?.tick() }
    source.resume()
    timer = source
  }

  private func tick() {
    guard status == "running", !finishing else { return }
    if callObserver.calls.contains(where: { !$0.hasEnded }) {
      pause(by: "call")
      return
    }
    let now = Self.now()
    if let lastTickAt, now - lastTickAt > 2000 {
      SessionDiag.log(
        "timer gapMs=\(now - lastTickAt) appState=\(UIApplication.shared.applicationState.rawValue)"
      )
    }
    lastTickAt = now
    let elapsed = now - startedAt - pausedTotal
    if let due = cues.lastIndex(where: { $0.atMs <= elapsed }), due > lastScheduledCue {
      // This cursor means scheduled, never proof that a person heard the sound.
      lastScheduledCue = due
      announce(cues[due].text, scheduledMs: cues[due].atMs)
    }
    if elapsed >= totalMs {
      finalElapsed = totalMs
      finishing = true
      timer?.cancel()
      timer = nil
      finishIfReady()
    }
  }

  private func finishIfReady() {
    guard finishing, !delivery.pending, status == "running" else { return }
    finishing = false
    status = "finished"
    teardown()
    emit()
  }

  private func teardown() {
    SessionDiag.log("teardown status=\(status) elapsedMs=\(elapsedMs())")
    finishing = false
    timer?.cancel()
    timer = nil
    silence()
    dropAudioSession()
    endBackground()
  }

  // MARK: Cues

  private func holdAudioSession() {
    guard speech else { return }
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playback, mode: .voicePrompt, options: [.mixWithOthers])
      try session.setActive(true)
      holdAudio = true
      audioActive = true
      preparedChime = makeChime()
      let prepared = preparedChime?.prepareToPlay() ?? false
      SessionDiag.log("audio session held (mixing); chime prepared=\(prepared)")
    } catch {
      SessionDiag.log(
        "audio hold FAILED code=\((error as NSError).code) \(error.localizedDescription)")
    }
  }

  private func dropAudioSession() {
    guard holdAudio else { return }
    holdAudio = false
    if chime !== preparedChime { preparedChime?.stop() }
    preparedChime = nil
    // Deactivate once nothing is playing (the final cue may still be speaking).
    releaseAudio()
  }

  // A chime, then the cue word. Activation failure must reach the fallback:
  // the physical-device log showed on-time ticks followed by !pla (561015905).
  private func announce(_ text: String, scheduledMs: Double) {
    silence()
    if speech { prepareSystemSounds() }
    let generation = delivery.schedule(text, atMs: scheduledMs)
    pendingWord = text
    SessionDiag.log(
      "cue scheduled word=\(text) dueMs=\(scheduledMs) actualMs=\(elapsedMs()) appState=\(UIApplication.shared.applicationState.rawValue)"
    )
    guard delivery.canAttempt(generation, nowMs: elapsedMs()) else {
      completeCue(generation, success: false, detail: "missed deadline")
      return
    }
    if vibration { AudioServicesPlaySystemSound(kSystemSoundID_Vibrate) }
    guard speech else {
      completeCue(generation, success: true, detail: "speech disabled")
      return
    }
    // Covers both primary playback and fallback. Completion is not an audibility receipt.
    let timeout = DispatchWorkItem { [weak self] in
      guard let self, self.delivery.token == generation else { return }
      self.completeCue(generation, success: false, detail: "playback timeout")
    }
    audioTimeout = timeout
    DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(6), execute: timeout)
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(
        .playback, mode: .voicePrompt,
        options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers])
      if !audioActive {
        try session.setActive(true)
        audioActive = true
      }
    } catch {
      audioActive = false
      SessionDiag.log(
        "audio activation failed code=\((error as NSError).code): \(error.localizedDescription); attempting system sound"
      )
      playCueViaSystemSounds(generation: generation)
      return
    }
    if let player = preparedChime ?? makeChime() {
      // Each cue owns its player, so a delayed delegate callback from a stopped
      // cue cannot match a later cue's player.
      preparedChime = nil
      chime = player
      player.currentTime = 0
      let attemptMs = elapsedMs()
      guard delivery.canAttempt(generation, nowMs: attemptMs) else {
        completeCue(generation, success: false, detail: "primary deadline expired")
        return
      }
      if player.play() {
        _ = delivery.start(generation, nowMs: attemptMs, systemSound: false)
        SessionDiag.log("cue primary started token=\(generation)")
        return
      }
      SessionDiag.log("chime refused; retry once; \(audioDescription())")
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(250)) { [weak self] in
        guard let self, self.delivery.canAttempt(generation, nowMs: self.elapsedMs()),
          self.chime === player
        else { return }
        let attemptMs = self.elapsedMs()
        player.currentTime = 0
        if player.play() {
          _ = self.delivery.start(generation, nowMs: attemptMs, systemSound: false)
          SessionDiag.log("cue primary retry started token=\(generation)")
        } else {
          self.chime = nil
          self.playCueViaSystemSounds(generation: generation)
        }
      }
    } else {
      playCueViaSystemSounds(generation: generation)
    }
  }

  // Bundled files eliminate speech-renderer races and are available before locking.
  private func prepareSystemSounds() {
    let files = [
      "Walk": "cue-walk", "Race walk": "cue-race-walk", "Run": "cue-run",
      "Done": "cue-done", "Resuming.": "cue-resuming",
    ]
    for (word, file) in files where cueSounds[word] == nil {
      guard let url = resourceURL(file, extension: "caf") else { continue }
      var id: SystemSoundID = 0
      let result = AudioServicesCreateSystemSoundID(url as CFURL, &id)
      if result == noErr { cueSounds[word] = id }
      SessionDiag.log("prepare sound word=\(word) result=\(result)")
    }
    if chimeSound == 0, let url = chimeURL() {
      let result = AudioServicesCreateSystemSoundID(url as CFURL, &chimeSound)
      SessionDiag.log("prepare chime result=\(result)")
    }
  }

  private func resourceURL(_ name: String, extension ext: String) -> URL? {
    for bundle in [Bundle.main, Bundle(for: SessionEngine.self)] {
      if let resource = bundle.url(forResource: "SessionRuntime", withExtension: "bundle"),
        let url = Bundle(url: resource)?.url(forResource: name, withExtension: ext)
      {
        return url
      }
      if let url = bundle.url(forResource: name, withExtension: ext) { return url }
    }
    return nil
  }

  private func chimeURL() -> URL? {
    let bundles = [Bundle.main, Bundle(for: SessionEngine.self)]
    return bundles.lazy.compactMap { bundle -> URL? in
      if let resources = bundle.url(forResource: "SessionRuntime", withExtension: "bundle"),
        let inner = Bundle(url: resources)?.url(forResource: "chime", withExtension: "wav")
      {
        return inner
      }
      return bundle.url(forResource: "chime", withExtension: "wav")
    }.first
  }

  private func playCueViaSystemSounds(generation: Int) {
    guard let word = pendingWord, let wordSound = cueSounds[word] else {
      completeCue(generation, success: false, detail: "fallback resource unavailable")
      return
    }
    guard delivery.start(generation, nowMs: elapsedMs(), systemSound: true) else {
      if delivery.token == generation && delivery.phase == .scheduled {
        completeCue(generation, success: false, detail: "fallback deadline expired")
      }
      return
    }
    pendingWord = nil
    SessionDiag.log(
      "system sound started token=\(generation) word=\(word) audioActive=\(audioActive)")
    let speakWord = { [weak self] in
      guard let self, self.delivery.token == generation, self.delivery.phase == .systemSound else {
        return
      }
      self.playingSystemSound = wordSound
      SessionDiag.log("system sound word requested token=\(generation)")
      AudioServicesPlaySystemSoundWithCompletion(wordSound) {
        DispatchQueue.main.async {
          self.completeCue(generation, success: true, detail: "system sound completion callback")
        }
      }
    }
    if chimeSound != 0 {
      playingSystemSound = chimeSound
      AudioServicesPlaySystemSoundWithCompletion(chimeSound) {
        DispatchQueue.main.async(execute: speakWord)
      }
    } else {
      speakWord()
    }
  }

  private func completeCue(_ generation: Int, success: Bool, detail: String) {
    guard delivery.finish(generation, success: success) else { return }
    SessionDiag.log(
      "cue \(delivery.phase.rawValue) token=\(generation) word=\(delivery.word) detail=\(detail)")
    if !success {
      cueWarning = "A cue could not play. Keep this screen open if it happens again."
      emit()
    }
    stopOutput()
    releaseAudio(force: true)
    finishIfReady()
  }

  private func audioDescription() -> String {
    let session = AVAudioSession.sharedInstance()
    let route = session.currentRoute.outputs.map { $0.portType.rawValue }.joined(separator: ",")
    return "category=\(session.category.rawValue) options=\(session.categoryOptions.rawValue) "
      + "route=\(route) otherAudio=\(session.isOtherAudioPlaying) "
      + "appState=\(UIApplication.shared.applicationState.rawValue)"
  }

  private func makeChime() -> AVAudioPlayer? {
    let bundles = [Bundle.main, Bundle(for: SessionEngine.self)]
    let url = bundles.lazy.compactMap { bundle -> URL? in
      if let resources = bundle.url(forResource: "SessionRuntime", withExtension: "bundle"),
        let inner = Bundle(url: resources)?.url(forResource: "chime", withExtension: "wav")
      {
        return inner
      }
      return bundle.url(forResource: "chime", withExtension: "wav")
    }.first
    guard let url, let player = try? AVAudioPlayer(contentsOf: url) else { return nil }
    player.delegate = self
    return player
  }

  func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    guard chime === player else { return }
    chime = nil
    player.currentTime = 0
    speakPendingWord()
  }

  func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
    guard chime === player else { return }
    chime = nil
    player.stop()
    speakPendingWord()
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance)
  {
    guard activeUtterance === utterance else { return }
    SessionDiag.log("speech started token=\(delivery.token)")
  }

  private func speakPendingWord() {
    guard let word = pendingWord else {
      releaseAudio()
      return
    }
    pendingWord = nil
    let utterance = AVSpeechUtterance(string: word)
    utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
    activeUtterance = utterance
    synthesizer.speak(utterance)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance)
  {
    guard activeUtterance === utterance else { return }
    activeUtterance = nil
    let generation = delivery.token
    DispatchQueue.main.async { [weak self] in
      self?.completeCue(generation, success: true, detail: "speech completion callback")
    }
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance)
  {
    guard activeUtterance === utterance else { return }
    completeCue(delivery.token, success: false, detail: "speech cancelled")
  }

  private func releaseAudio(force: Bool = false) {
    guard
      force
        || (activeUtterance == nil && !synthesizer.isSpeaking && pendingWord == nil
          && chime?.isPlaying != true)
    else { return }
    audioTimeout?.cancel()
    audioTimeout = nil
    let session = AVAudioSession.sharedInstance()
    if holdAudio && audioActive {
      do {
        try session.setCategory(.playback, mode: .voicePrompt, options: [.mixWithOthers])
        SessionDiag.log("unduck via category change")
      } catch {
        SessionDiag.log("unduck FAILED \(error.localizedDescription)")
      }
      return
    }
    try? session.setActive(false, options: .notifyOthersOnDeactivation)
    if audioActive { SessionDiag.log("audio session deactivated") }
    audioActive = false
  }

  // Stops the current cue without changing ducking or the session.
  private func stopOutput() {
    if let id = playingSystemSound {
      AudioServicesDisposeSystemSoundID(id)
      if id == chimeSound { chimeSound = 0 }
      cueSounds = cueSounds.filter { $0.value != id }
      playingSystemSound = nil
    }
    audioTimeout?.cancel()
    audioTimeout = nil
    pendingWord = nil
    activeUtterance = nil
    if let chime, chime.isPlaying {
      if chime === preparedChime { chime.pause() } else { chime.stop() }
    }
    chime = nil
    if synthesizer.isSpeaking { synthesizer.stopSpeaking(at: .immediate) }
  }

  private func silence() {
    delivery.cancel()
    stopOutput()
    // Do not depend on a speech callback after stop; it may never arrive.
    releaseAudio(force: true)
  }

  // MARK: Calls

  func callObserver(_ callObserver: CXCallObserver, callChanged call: CXCall) {
    if !call.hasEnded { pause(by: "call") }
  }

  // MARK: State

  func snapshot() -> [String: Any] {
    [
      "status": status,
      "sessionKey": sessionKey as Any,
      "elapsedMs": elapsedMs(),
      "totalMs": totalMs,
      "pausedBy": pausedBy as Any,
      "backgroundCapable": backgroundCapable,
      "backgroundError": backgroundError as Any,
      "cueWarning": cueWarning as Any,
    ]
  }

  private func emit() {
    onChange?(snapshot())
  }
}

// Confirm both the native running state and live-builder startup. The builder
// is discarded at the end; this app does not save a Health workout.
@available(iOS 26.0, *)
final class WorkoutKeeper: NSObject, HKWorkoutSessionDelegate {
  private let session: HKWorkoutSession
  private let builder: HKLiveWorkoutBuilder
  private let onRunning: () -> Void
  private let onFailure: (String) -> Void
  private var running = false
  private var collecting = false
  private var ended = false
  private var readySent = false

  init(
    healthStore: HKHealthStore, onRunning: @escaping () -> Void,
    onFailure: @escaping (String) -> Void
  ) throws {
    let configuration = HKWorkoutConfiguration()
    configuration.activityType = .walking
    configuration.locationType = .outdoor
    session = try HKWorkoutSession(healthStore: healthStore, configuration: configuration)
    builder = session.associatedWorkoutBuilder()
    builder.dataSource = HKLiveWorkoutDataSource(
      healthStore: healthStore, workoutConfiguration: configuration)
    self.onRunning = onRunning
    self.onFailure = onFailure
    super.init()
    session.delegate = self
  }

  func start() {
    session.prepare()
    let start = Date()
    session.startActivity(with: start)
    builder.beginCollection(withStart: start) { [weak self] success, error in
      DispatchQueue.main.async {
        guard let self, !self.ended else { return }
        SessionDiag.log("workout collection success=\(success) error=\(String(describing: error))")
        if success {
          self.collecting = true
          self.confirmReady()
        } else {
          self.onFailure("The workout service could not start. Keep this screen open.")
        }
      }
    }
  }

  private func confirmReady() {
    guard running, collecting, !ended, !readySent else { return }
    readySent = true
    onRunning()
  }

  func end() {
    ended = true
    session.delegate = nil
    session.end()
    builder.discardWorkout()
  }

  func pause() { session.pause() }
  func resume() { session.resume() }

  func workoutSession(
    _ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState,
    from fromState: HKWorkoutSessionState, date: Date
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self, !self.ended else { return }
      SessionDiag.log("workout state \(fromState.rawValue) -> \(toState.rawValue)")
      self.running = toState == .running
      if toState == .running { self.confirmReady() }
      if toState == .stopped || toState == .ended {
        self.onFailure("Screen-off support stopped. Keep this screen open to continue.")
      }
    }
  }

  func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
    DispatchQueue.main.async { [weak self] in
      guard let self, !self.ended else { return }
      SessionDiag.log("workout error: \(error)")
      self.onFailure("Screen-off support failed. Keep this screen open to continue.")
    }
  }
}
