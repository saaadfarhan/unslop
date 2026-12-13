const tty = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR
const paint = (code: number) => (s: string) => (tty ? `\u001b[${code}m${s}\u001b[0m` : s)

export const bold = paint(1)
export const dim = paint(2)
export const red = paint(31)
export const green = paint(32)
export const yellow = paint(33)
export const cyan = paint(36)

export const check = (s: string) => `${green('PASS')} ${s}`
export const fail = (s: string) => `${red('FAIL')} ${s}`
export const bullet = dim('·')

export function header(icon: string, text: string): string {
  return `${icon} ${text}`
}

export function indent(text: string, pad = '  '): string {
  return text
    .split('\n')
    .map((line) => pad + line)
    .join('\n')
}
