/* What the rule check says in the terminal. */

const paint = (code) => (text) =>
  process.stdout.isTTY && !process.env.NO_COLOR ? `\u001B[${code}m${text}\u001B[0m` : text;
const bold = paint(1);
const quiet = paint(2);
const red = paint(31);
const green = paint(32);

export const count = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;
const place = ({ path, line }) => `${path}:${line}`;
const widest = (rules) => Math.min(60, Math.max(0, ...rules.map((rule) => place(rule).length)));

export function printList({ rules, unsure, files }) {
  if (!rules.length) {
    console.log(`No permission rules found in ${count(files, "file")}.`);
    console.log("The check knows a rule by its words. Name your own functions: --asks mayEdit --guards stopUnless");
    return;
  }
  const width = widest(rules);
  for (const rule of rules) console.log(`${place(rule).padEnd(width)}  ${rule.kind.padEnd(10)}  ${rule.code}`);
  console.log(`\n${count(rules.length, "rule")} in ${count(new Set(rules.map((rule) => rule.path)).size, "file")}.`);
  printUnsure(unsure);
}

function printUnsure(unsure) {
  if (!unsure.length) return;
  console.log(`\nNot tried, because the result of the check is used further on: ${count(unsure.length, "call")}`);
  for (const one of unsure.slice(0, 10)) console.log(quiet(`  ${place(one)}  ${one.code}`));
  if (unsure.length > 10) console.log(quiet(`  and ${unsure.length - 10} more`));
  console.log("The rule inside the check is tried. Whether each of these places calls it needs a test of its own.");
}

/** How long the rest takes: one run for each rule, and one for each file to see whether any test loads it. */
export function timeLeft(rules, { seconds, workers }) {
  const files = new Set(rules.map((rule) => rule.path)).size;
  const minutes = Math.round(((rules.length + files) * seconds) / workers / 60);
  return minutes ? `, so the rest takes about ${minutes} min` : "";
}

export function printStart(rules, { command, warning, seconds, workers, alone }) {
  const copies = `${count(workers, "copy", "copies")} at once${timeLeft(rules, { seconds, workers })}.`;
  console.log(
    `${count(rules.length, "rule")} found. Each one is deleted in a copy of the app, then the tests run: ${command}`,
  );
  console.log(quiet(`The tests pass in the untouched copy (${seconds.toFixed(1)} s). ${copies}`));
  if (alone) console.log("The tests failed when several copies ran at once, so the rules are tried one by one.");
  if (warning) console.log(red(warning));
  console.log("");
}

export function printResult(rule, width) {
  const word = rule.noticed ? green("noticed") : red(bold("MISSED "));
  console.log(`${word}  ${place(rule).padEnd(width)}  ${rule.code}${rule.late ? " (the tests never ended)" : ""}`);
}
export const widthOf = widest;

export function printEnd(results, unsure) {
  const missed = results.filter((rule) => !rule.noticed);
  console.log(`\n${bold(`${results.length - missed.length} of ${count(results.length, "rule")} noticed.`)}`);
  if (missed.length) {
    console.log(`\nNo test fails without ${missed.length === 1 ? "this one" : `these ${missed.length}`}:\n`);
    for (const rule of missed) {
      console.log(`  ${bold(place(rule))}  ${rule.code}`);
      console.log(quiet(`    Tried: ${rule.does}.${rule.loaded ? "" : " No test loads this file."}`));
    }
  }
  printUnsure(unsure);
  if (missed.length)
    console.log(`\nTo have the missing tests written, paste this to your coding agent:\n\n${promptFor(missed)}`);
}

/** The prompt that has the missing tests written. */
export const promptFor = (missed) =>
  [
    "These permission rules can be deleted and every test still passes. Write one test for each: sign in as somebody",
    "the rule stops, try the action through the function or route the app uses, and expect the refusal and unchanged",
    "data. Do not change the rules. Then delete each rule for a moment, see its test fail, and put the rule back.",
    "",
    ...missed.map((rule) => `- ${place(rule)}: ${rule.code} (tried: ${rule.does})`),
  ].join("\n");
