# Social cut for X: 4:5 portrait, 54 columns, one rule, ~25 seconds.
# Record with: pnpm demo:x   (or: vhs examples/x-demo.tape)
#
# Why not the README GIF: at 1200x780 / 15px the text shrinks to nothing in a
# timeline. X also re-encodes GIFs to video, so export MP4 directly — sharper
# and smaller. Post examples/x-demo.mp4.

Output examples/x-demo.mp4

Require git
Require ttyd

Set Shell "bash"
Set FontFamily "JetBrains Mono"
Set FontSize 34
Set Width 1200
Set Height 1500
Set Padding 20
Set BorderRadius 8
Set WindowBar "Colorful"
Set Theme "Catppuccin Mocha"
Set Framerate 30
Set TypingSpeed 20ms

Hide
Type "PS1='$ '; clear"
Enter
Sleep 300ms
Show

Type "bash examples/setup-demo-repo.sh"
Enter
Sleep 1s

Type "cd .unslop-demo"
Enter
Sleep 500ms

# One fix commit -> one rule. Shorter path means bigger type on screen.
Type "../unslop learn HEAD"
Enter
Sleep 6s

# The fixed tree is clean.
Type "../unslop check"
Enter
Sleep 2s

# An agent reintroduces the bug in a new file (kept off-camera).
Hide
Type "cp ../examples/fixtures/dialog-bad.tsx src/Dialog.tsx"
Enter
Sleep 300ms
Show

# The guardrail fires, with the replacement the fix commit chose.
Type "../unslop check"
Enter
Sleep 7s

Hide
Type "rm src/Dialog.tsx"
Enter
Sleep 1s
Show
