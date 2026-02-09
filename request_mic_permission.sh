#!/bin/bash
# Workaround: Explicitly request microphone permission using Apple's APIs

osascript << 'APPLESCRIPT'
use framework "AVFoundation"
use scripting additions

set audioSession to current application's AVCaptureDevice's requestAccessForMediaType:"vide" completionHandler:(missing value)
APPLESCRIPT
