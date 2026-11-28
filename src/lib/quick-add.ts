// Parses what someone types into the "add item" box: "melk", "2 egg", "2 dl melk",
// "500g hakket kjøtt", "melkesjokolade 600g". Pure; the caller links the name to a food and aisle.

const UNIT_WORDS: Record<string, string> = {
  kg: 'kg', g: 'g', gram: 'g',
  l: 'l', liter: 'l', dl: 'dl', ml: 'ml',
  krm: 'krm', ts: 'ts', teskje: 'ts', ss: 'ss', spiseskje: 'ss',
  stk: 'stk', stykk: 'stk',
  fedd: 'fedd', pk: 'pk', pakke: 'pk', boks: 'boks', bunt: 'bunt',
  neve: 'neve', klype: 'klype', skive: 'skive', kvist: 'kvist',
}

// Longest words first so "gram" is tried before "g". A unit only counts when
// followed by whitespace, so "2 løk" is two onions, not 2 litres of "øk". Without a
// unit the name must be separated by whitespace, so "7up" stays a name.
const UNIT_ALT = Object.keys(UNIT_WORDS).sort((a, b) => b.length - a.length).join('|')
const PATTERN = new RegExp(`^(\\d+(?:[.,]\\d+)?)(?:\\s*(${UNIT_ALT})(?=\\s)\\s*|\\s+)(.+)$`, 'i')
// The amount after the name ("melkesjokolade 600g", "cola 1,5 l"). Here a unit is required,
// so names that end in a number ("omega 3") stay names.
const TRAILING = new RegExp(`^(.+?)\\s+(\\d+(?:[.,]\\d+)?)\\s*(${UNIT_ALT})$`, 'i')

export interface QuickAdd {
  name: string
  amount: number | null
  unit: string | null
}

/**
 * Several lines at once ("2 dl melk" / "- 500 g mel" / "1. 3 egg"): one item per
 * non-empty line, with bullets, checkboxes and list numbers stripped first.
 */
export function parseIngredientLines(input: string): QuickAdd[] {
  return input
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•·]\s*(?:\[[ xX]\]\s*)?|\d+[.)]\s+)/, ''))
    .map(parseQuickAdd)
    .filter((item): item is QuickAdd => item !== null)
}

export function parseQuickAdd(input: string): QuickAdd | null {
  const text = input.trim().replace(/\s+/g, ' ')
  if (!text) return null

  const lead = PATTERN.exec(text)
  const trail = lead ? null : TRAILING.exec(text)
  const [num, unit, name] = lead ? [lead[1], lead[2], lead[3]] : trail ? [trail[2], trail[3], trail[1]] : []
  if (num && name?.trim()) {
    const amount = Number(num.replace(',', '.'))
    if (Number.isFinite(amount) && amount > 0) {
      return {
        name: name.trim().slice(0, 200),
        amount,
        unit: unit ? UNIT_WORDS[unit.toLowerCase()] : null,
      }
    }
  }
  return { name: text.slice(0, 200), amount: null, unit: null }
}
