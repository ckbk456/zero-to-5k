# Store listing and review notes — draft

Do not publish until the curriculum, physical-device runtime checks, privacy policy, contact details, and store declarations in [release.md](release.md) are complete. Verify every description against the release build.

## Listing copy

**Name:** Zero to 5K  
**Subtitle:** Begin your race-walking habit  
**Short description:** Build toward 40 minutes of race walking, one manageable session at a time.

Start a race-walking habit with a clear plan and a simple timer. Zero to 5K guides you through warm-ups, race-walking intervals, easy walking, and cool-downs across 12 stages. Aim for three sessions a week, take rest days, and repeat a stage whenever you want more practice.

Hear short cues while listening to your own music or podcasts. Preview a session, start when ready, pause when needed, and see what you completed afterward. Your effort check-in helps you reflect on the session; progress never depends on going faster or pushing through pain.

The goal is 40 minutes of continuous race walking. At 8:00 per kilometre, that equals 5 km; distance and pace are not measured or required. Completing your planned time counts.

- A simple 12-stage race-walking plan, with three sessions per stage
- Spoken interval cues, sound and vibration settings, and a short cue check
- Pause, resume, and end controls
- Session history stored on your device
- No account, advertising, or location tracking

For generally healthy adults. This app provides fitness guidance, not medical advice or rehabilitation. It cannot judge race-walking technique or certify competition legality. Background cue availability depends on platform support and permissions; follow the app's screen-on guidance when needed.

## Store fields to finish

Publisher legal identity, support email/URL, privacy policy URL, copyright, category (Health & Fitness), age/content ratings, regions, pricing, app screenshots, and release notes. Use screenshots from the actual reviewed build. No login or reviewer account is required. Do not market an implemented 10K program: the second stage is a researched proposal only.

## Reviewer notes

The app runs offline. Fresh launch shows a brief welcome/safety flow, then the stage plan. Settings → Try the cues runs a short audio check without adding workout progress. For a workout, select a stage/session, preview it, and tap the start control. Pause/Resume and End are available during a session. The full first session includes a warm-up, so use the cue check to hear audio promptly.

iOS requests HealthKit workout authorization to keep a user-started interval workout active with the screen locked on supported iOS versions. It requests no health-data reads and writes no completed workouts. The app contains no GPS tracking or continuous silent-audio loop. Where background operation is unavailable, it displays screen-on guidance. Include the exact supported OS and device results in the actual submission notes.

Android runs a visible foreground notification during a user-started workout, with interval information and controls. Its `specialUse` justification is time-sensitive interval audio and a monotonic workout clock while the screen is off, without health-sensor recording. Prepare a video of starting, locking, hearing a cue, using notification controls, and ending the service for the foreground-service declaration. Store acceptance of this use case has not been established.

Review must not assume that simulator success proves headphone behavior, music/podcast interruptions, calls, or battery use. Record those separately in the workout runtime guide before making the corresponding reliability claims.
