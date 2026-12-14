# Record with: pnpm demo:relational:record   (or: vhs examples/relational.tape)
#
# The v0.2 story, ~18 seconds:
#   1. flat ladder loses to a HEAD counterexample, un-scoped `has` loses too
#   2. scoped rule wins and is saved
#   3. relational rule + the async effect kept as a good fixture
#   4. buggy parent exits 1, fixed HEAD exits 0
#
# 4:5 portrait at 30 px type. X renders media ~600 px wide, so a 15 px terminal
# shrinks to noise. 30 px leaves ~60 columns; ./fmt condenses annotations to
# that width (examples/relational-fmt.sh) without changing any claim.
#
# Output lands next to this file as relational.gif.

Output examples/relational.gif

Require git
Require ttyd

Set Shell "bash"
Set FontFamily "JetBrains Mono"
Set FontSize 30
Set Width 1200
Set Height 1500
Set Padding 20
Set BorderRadius 8
Set WindowBar "Colorful"
Set Theme "Catppuccin Mocha"
Set Framerate 20
Set TypingSpeed 12ms

Hide
Type "PS1='unslop $ '; clear"
Enter
Sleep 200ms
Type "bash examples/setup-relational-demo.sh >/dev/null && cd .unslop-relational-demo && rm -rf .unslop && set -o pipefail && clear"
Enter
Sleep 800ms
Show

# 1. Flat candidates hit HEAD or miss the bug; un-scoped `has` hits HEAD too.
Type "../unslop explain HEAD --verbose | ./fmt ladder"
Enter
Sleep 4.5s

Hide
Type "clear"
Enter
Sleep 150ms
Show

# 2. Save the scoped rule; four oracle lines, no verbose preview.
Type "../unslop learn HEAD | ./fmt learn"
Enter
Sleep 2.2s

Hide
Type "clear"
Enter
Sleep 150ms
Show

# 3. The relational rule, then the HEAD async effect saved as good-2.
Type "sed -n '/^rule:/,$p' .unslop/rules/*.yml"
Enter
Sleep 2s

Type "cat .unslop/fixtures/*/good-2.tsx"
Enter
Sleep 2.2s

Hide
Type "clear"
Enter
Sleep 150ms
Show

# 4. Same contract as check: findings exit non-zero.
Type "../unslop check --at HEAD^ | ./fmt check; echo exit=$?"
Enter
Sleep 1.8s

Type "../unslop check | ./fmt check; echo exit=$?"
Enter
Sleep 1.8s
