# Record with: pnpm demo:relational:record   (or: vhs examples/relational.tape)
#
# The v0.2 story, ~14 seconds:
#   1. flat ladder loses to a HEAD counterexample, un-scoped `has` loses too
#   2. scoped rule wins and is saved
#   3. rule tree + the async effect kept as a good fixture
#   4. buggy parent exits 1, fixed HEAD exits 0
#
# Output lands next to this file as relational.gif.

Output examples/relational.gif

Require git
Require ttyd

Set Shell "bash"
Set FontFamily "JetBrains Mono"
Set FontSize 15
Set Width 1200
Set Height 850
Set Padding 20
Set BorderRadius 8
Set WindowBar "Colorful"
Set Theme "Catppuccin Mocha"
Set Framerate 30
Set TypingSpeed 12ms

Hide
Type "PS1='unslop $ '; clear"
Enter
Sleep 200ms
Type "bash examples/setup-relational-demo.sh >/dev/null && cd .unslop-relational-demo && rm -rf .unslop && clear"
Enter
Sleep 800ms
Show

# 1. Flat patterns hit HEAD; un-scoped containment hits the async effect too.
Type "../unslop explain HEAD --verbose | head -n 18"
Enter
Sleep 4.5s

Hide
Type "clear"
Enter
Sleep 150ms
Show

# 2. Save the scoped rule.
Type "../unslop learn HEAD"
Enter
Sleep 2.5s

Hide
Type "clear"
Enter
Sleep 150ms
Show

# 3. The relational rule and the HEAD counterexample saved as good-2.
Type "sed -n '/^rule:/,$p' .unslop/rules/*.yml; echo; cat .unslop/fixtures/*/good-2.tsx"
Enter
Sleep 2.5s

Hide
Type "clear"
Enter
Sleep 150ms
Show

# 4. Same contract as check: findings exit non-zero.
Type "../unslop check --at HEAD^; echo parent-exit=$?; ../unslop check; echo head-exit=$?"
Enter
Sleep 2.8s
