// Builds roster.recording.jsonl.gz: a made-up student session in the BYU CS Code Recorder
// format that STARTS FROM the professor's starter file (roster_starter.py) instead of an
// empty file. Not a real student. Run: node make-recording.js  (rewrites the .gz + roster.py)
//
// What the student does (moves split at 20 s pauses):
//   0:00 opens the starter (the recorder's opening snapshot)
//   1:10 add_player       — fills the body, typing in small bursts
//   3:05 remove_player + find_number
//   4:40 roster_lines     — first with sorted(roster), which is fine
//   6:30 runs into nothing, adds a check print at the bottom, then removes it
//   8:00 main()           — the menu loop
//   10:15 add_player      — goes back and adds the range check (an edge it skipped)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const DOC = 'c:\\Users\\student01\\cs111\\practice\\roster.py';
const T0 = Date.parse('2026-11-30T18:00:00.000Z');
let text = fs.readFileSync(path.join(__dirname, 'roster_starter.py'), 'utf8');
const events = [];
const push = (ms, offset, oldFragment, newFragment) => events.push({
  type: 'edit', editor: 'vscode', recorderVersion: '2026.5.1',
  timestamp: new Date(T0 + ms).toISOString(), document: DOC, offset, oldFragment, newFragment,
});

// Opening snapshot: offset 0, oldFragment === newFragment === the whole file.
push(0, 0, text, text);

let clock = 0;
// Replace `oldStr` (first match after `anchor`) with `newStr`, typed in chunks of ~12 chars,
// one chunk every `gapMs`. The first chunk also deletes oldStr.
function type(atS, anchor, oldStr, newStr, gapMs = 900) {
  clock = Math.max(clock, atS * 1000);
  const a = text.indexOf(anchor);
  if (a < 0) throw new Error('anchor not found: ' + anchor);
  let off = text.indexOf(oldStr, a);
  if (off < 0) throw new Error('old not found: ' + oldStr);
  if (oldStr) { push(clock, off, oldStr, ''); text = text.slice(0, off) + text.slice(off + oldStr.length); clock += 400; }
  for (let i = 0; i < newStr.length; i += 12) {
    const chunk = newStr.slice(i, i + 12);
    push(clock, off, '', chunk);
    text = text.slice(0, off) + chunk + text.slice(off);
    off += chunk.length;
    clock += gapMs;
  }
}

type(70, 'def add_player', 'pass', [
  'name = name.strip()',
  '    if name == "" or number in roster:',
  '        return False',
  '    roster[number] = name',
  '    return True',
].join('\n'));

type(185, 'def remove_player', 'pass', [
  'if number not in roster:',
  '        return None',
  '    return roster.pop(number)',
].join('\n'));
type(200, 'def find_number', 'pass', [
  'for number, player in roster.items():',
  '        if player.lower() == name.lower():',
  '            return number',
  '    return None',
].join('\n'));

type(280, 'def roster_lines', 'pass', [
  'lines = []',
  '    for number in sorted(roster):',
  '        lines.append(str(number) + " - " + roster[number])',
  '    return lines',
].join('\n'));

// A quick check print at the end of the file, then taken out again.
const check = '\nprint(roster_lines({12: "Dee", 7: "Ana"}))\n';
type(390, 'if __name__', '    main()\n', '    main()\n' + check);
clock += 25000;
{ const off = text.indexOf(check); push(clock, off, check, ''); text = text.slice(0, off) + text.slice(off + check.length); clock += 500; }

type(480, 'def main', '    pass\n', [
  '    while True:',
  '        choice = input("(a)dd (r)emove (f)ind (s)how (q)uit: ").strip().lower()',
  '        if choice == "a":',
  '            number = int(input("Number: "))',
  '            name = input("Name: ")',
  '            if not add_player(roster, number, name):',
  '                print("Could not add that player.")',
  '        elif choice == "r":',
  '            name = remove_player(roster, int(input("Number: ")))',
  '            print(name if name else "Nobody wears that number.")',
  '        elif choice == "f":',
  '            number = find_number(roster, input("Name: "))',
  '            print(number if number is not None else "Not on the roster.")',
  '        elif choice == "s":',
  '            for line in roster_lines(roster):',
  '                print(line)',
  '        elif choice == "q":',
  '            break',
  '',
].join('\n'), 700);

// Goes back to add the range check it skipped.
type(615, 'def add_player', 'if name == "" or number in roster:', 'if name == "" or number in roster or number < 0 or number > 99:');

fs.writeFileSync(path.join(__dirname, 'roster.recording.jsonl.gz'),
  zlib.gzipSync(events.map((e) => JSON.stringify(e)).join('\n') + '\n', { mtime: 0 }));
fs.writeFileSync(path.join(__dirname, 'roster.py'), text);
console.log(`${events.length} events, ${Math.round(clock / 1000)} s`);
