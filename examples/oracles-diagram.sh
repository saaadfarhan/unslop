#!/usr/bin/env bash
# Prints the four-oracle diagram from README.md with ANSI colour, for the
# static VHS screenshot in examples/oracles.tape.
set -euo pipefail

bold=$'\033[1m'
dim=$'\033[2m'
red=$'\033[31m'
green=$'\033[32m'
yellow=$'\033[33m'
cyan=$'\033[36m'
reset=$'\033[0m'

printf '%s\n' "${bold}fix commit 2993044${reset}"
printf '%s\n' "  ${red}- setTimeout(() => input.focus(), 0)${reset}"
printf '%s\n' "  ${green}+ if (open) inputRef.current?.focus()${reset}"
printf '\n'
printf '%s\n' "${cyan}candidate${reset}  ${bold}setTimeout(\$\$\$ARGS, \$ARG2)${reset}"
printf '%s\n' "  ${dim}├─${reset} ${bold}${cyan}①${reset}  matches the removed code ${dim}..................${reset} ${green}✔${reset}"
printf '%s\n' "  ${dim}├─${reset} ${bold}${cyan}②${reset}  does not match the fix ${dim}....................${reset} ${green}✔${reset}"
printf '%s\n' "  ${dim}├─${reset} ${bold}${cyan}③${reset}  zero hits in the working tree ${dim}.............${reset} ${red}✘${reset}"
printf '%s\n' "  ${dim}│${reset}    ${yellow}negative corpus:${reset} ${bold}useDebounced.ts:8${reset}"
printf '%s\n' "  ${dim}│${reset}      setTimeout(..., delay)  ${dim}← a legitimate debounce${reset}"
printf '%s\n' "  ${dim}│${reset}      ${red}the pattern is too broad${reset}"
printf '%s\n' "  ${dim}└─${reset} ${bold}${cyan}④${reset}  real ast-grep over fixtures ${dim}...............${reset} ${yellow}not reached${reset}"
printf '\n'
printf '%s\n' "${green}${bold}tighten${reset}    ${bold}setTimeout(\$\$\$ARGS, 0)${reset}"
printf '%s\n' "  ${dim}├─${reset} ${bold}${cyan}①${reset}  ${green}✔${reset}    ②${reset}  ${green}✔${reset}    ③${reset}  ${green}✔${reset}    ④${reset}  ${green}✔${reset}"
printf '%s\n' "  ${dim}└─${reset} ${green}✅${reset} ${green}${bold}.unslop/rules/no-set-timeout-zero.yml${reset}"
