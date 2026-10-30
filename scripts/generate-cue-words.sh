#!/bin/bash
set -euo pipefail
# macOS only. Short, bundled PCM cues for the system-sound fallback, prepared
# independently of AVAudioSession activation. No synthesis or file races at Start.
cue_root="$(cd "$(dirname "$0")/.." && pwd)/modules/session-runtime/ios"
say -v Samantha --data-format=LEI16@22050 -o "$cue_root/cue-walk.caf" 'Walk'
say -v Samantha --data-format=LEI16@22050 -o "$cue_root/cue-race-walk.caf" 'Race walk'
say -v Samantha --data-format=LEI16@22050 -o "$cue_root/cue-run.caf" 'Run'
say -v Samantha --data-format=LEI16@22050 -o "$cue_root/cue-done.caf" 'Done'
say -v Samantha --data-format=LEI16@22050 -o "$cue_root/cue-resuming.caf" 'Resuming'
