# Render with: vhs examples/oracles.tape   (run from the repository root)
#
# Static screenshot of the four-oracle diagram at the top of README.md.
# Requires: vhs, ttyd, bash. Output lands next to this file as oracles.png.

Require bash

Set Shell "bash"
Set FontFamily "DejaVu Sans Mono"
Set FontSize 26
Set Width 1120
Set Height 640
Set Padding 28
Set BorderRadius 10
Set WindowBar "Colorful"
Set Theme "Catppuccin Mocha"
Set TypingSpeed 1ms

Hide
Type "PS1=''; clear; bash examples/oracles-diagram.sh"
Enter
Sleep 800ms
Show

Screenshot examples/oracles.png
