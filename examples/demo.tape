# Record with: vhs examples/demo.tape   (run from the repository root)
#
# Requires: vhs, ttyd, ffmpeg, git, and Node >= 22.18 (the ./unslop launcher
# finds a local Node if one is not on PATH).
#
# Output lands next to this file as demo.gif.

Output examples/demo.gif

Require git
Require ttyd

Set Shell "bash"
Set FontFamily "JetBrains Mono"
Set FontSize 15
Set Width 1200
Set Height 780
Set Padding 20
Set BorderRadius 8
Set WindowBar "Colorful"
Set Theme "Catppuccin Mocha"
Set Framerate 30
Set TypingSpeed 25ms

Hide
Type "PS1='unslop $ '; clear"
Enter
Sleep 300ms
Show

Type "bash examples/setup-demo-repo.sh"
Enter
Sleep 1.5s

Type "git -C .unslop-demo log --oneline"
Enter
Sleep 2s

# Learn the JSON round-trip rule from the older fix commit.
Type "./unslop learn HEAD^ --repo .unslop-demo"
Enter
Sleep 5s

# Learn the setTimeout rule from the newer fix commit.
Type "./unslop learn HEAD --repo .unslop-demo"
Enter
Sleep 5s

Type "./unslop list --repo .unslop-demo"
Enter
Sleep 4s

# The fixed tree is clean.
Type "./unslop check --repo .unslop-demo"
Enter
Sleep 2s

# The same rules against the buggy revision they were learned from.
Type "./unslop check --at HEAD^ --repo .unslop-demo"
Enter
Sleep 4s

# An agent reintroduces the bug in a brand-new file.
Hide
Type "cp examples/fixtures/dialog-bad.tsx .unslop-demo/src/Dialog.tsx"
Enter
Sleep 500ms
Show

Type "./unslop check --repo .unslop-demo"
Enter
Sleep 5s

# Clean up the working tree without showing it, then hold the final frame.
Hide
Type "rm .unslop-demo/src/Dialog.tsx"
Enter
Sleep 2s
Show
