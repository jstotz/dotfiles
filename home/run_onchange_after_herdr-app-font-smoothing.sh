#!/bin/sh
set -eu

# Herdr's macOS renderer thickens light-on-dark text unless the app opts out of
# font smoothing; Ghostty draws without it by default.
defaults write dev.herdr.app AppleFontSmoothing -int 0
