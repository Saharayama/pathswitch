'use strict';
const vscode = require('vscode');
const convert = require('./pathConverter');
const commands = require('./package.json').contributes.commands;
const pickKeys = {
  slash: 'S',
  backslash: 'B',
  windows: 'W',
  bash: 'G',
  wsl: 'L',
  profile: 'P',
  tilde: 'T',
  home: 'H',
  escape: 'E',
  unescape: 'U',
  unquote: 'Q'
};

async function unquoteAtCursors(editor) {
  const doc = editor.document, version = doc.version;
  const regularOffsets = new Set();
  const requests = [];
  for (const {active} of editor.selections) {
    const {line, character} = active;
    const offset = doc.offsetAt(active);
    const text = doc.lineAt(line).text;
    const pair = convert.findQuotePair(text, character);
    if (pair) {
      const quoted = text.slice(pair.start,pair.end+1);
      if (convert(quoted, 'unquote') !== quoted) {
        const lineStart = offset - character;
        const start = lineStart + pair.start, end = lineStart + pair.end;
        if (!pair.join) {
          regularOffsets.add(start);
          regularOffsets.add(end);
        }
        requests.push({offset, start, end, join:pair.join});
        continue;
      }
    }
    requests.push({offset});
  }
  const deletions = new Set();
  const targets = [];
  for (const {offset, start, end, join} of requests) {
    // Prefer removing a complete surrounding pair if a join would share either delimiter.
    if (start === undefined || (join && (regularOffsets.has(start) || regularOffsets.has(end)))) {
      targets.push({start:offset, length:0, i:targets.length});
      continue;
    }
    if (deletions.has(start)) continue;
    deletions.add(start);
    deletions.add(end);
    targets.push({start, length:end-start-1, i:targets.length});
  }
  if (!deletions.size) return vscode.window.setStatusBarMessage('取り除ける引用符の組が見つかりません。',3000);

  const offsets = [...deletions].sort((a,b) => a-b);
  const ok = await editor.edit(edit => {
    for (const offset of offsets) {
      edit.delete(new vscode.Range(doc.positionAt(offset),doc.positionAt(offset+1)));
    }
  },{undoStopBefore:true,undoStopAfter:true});
  if (!ok) return vscode.window.showWarningMessage('引用符を編集できませんでした。');
  if (doc.version !== version + 1 || editor !== vscode.window.activeTextEditor) return;

  let removed = 0;
  const selections = [];
  for (const {start, length, i} of targets.sort((a,b) => a.start-b.start)) {
    while (removed < offsets.length && offsets[removed] < start) removed++;
    const a = doc.positionAt(start - removed);
    const b = doc.positionAt(start - removed + length);
    selections[i] = new vscode.Selection(a,b);
  }
  editor.selections = selections;
}

function unquotedRanges(original, value) {
  const parts = original.split(/(\r\n|\r|\n)/);
  const ranges = [];
  let offset = 0;
  value.split(/(\r\n|\r|\n)/).forEach((part,i) => {
    const before = parts[i];
    if (before !== part) {
      const start = offset + before.length - before.trimStart().length;
      const end = offset + before.trimEnd().length - 2;
      ranges.push({start, end});
    }
    offset += part.length;
  });
  return ranges;
}

function overlaps(a, b) {
  return a.start < b.start + b.text.length && b.start < a.start + a.text.length;
}

function sameExpansion(a, b) {
  return a.expanded && b.expanded && a.start === b.start && a.text.length === b.text.length;
}

function unquoteRows(doc, rows) {
  const candidates = rows.map(row => {
    const {s} = row;
    let blocked = false;
    const value = row.text.replace(/[^\r\n]+/g, (part, offset) => {
      const {line, character} = doc.positionAt(row.start+offset);
      if (convert.hasIndependentQuotePairs(doc.lineAt(line).text,character,character+part.length)) {
        blocked = true;
        return part;
      }
      return convert(part, 'unquote');
    });
    if (blocked || value !== row.text || s.isEmpty || s.start.line !== s.end.line) return {...row, value};
    if (/^(['"`]).*\1$/.test(row.text.trim())) return {...row, value};

    const line = doc.lineAt(s.start.line).text;
    const pair = convert.findSelectionQuotePair(line, s.start.character, s.end.character);
    if (!pair) return {...row, value};

    const text = line.slice(pair.start,pair.end+1);
    const expandedValue = convert(text, 'unquote');
    if (expandedValue === text) return {...row, value};
    const start = row.start - s.start.character + pair.start;
    const range = new vscode.Range(doc.positionAt(start),doc.positionAt(start+text.length));
    return {...row, start, range, text, value:expandedValue, expanded:true, join:pair.join};
  });

  const approved = [];
  // Keep explicit selections first, then prefer a complete pair over joining two groups.
  for (const candidate of candidates.filter(r => r.expanded).sort((a,b) => Number(!!a.join)-Number(!!b.join))) {
    if (candidates.some(other => other.i !== candidate.i && !other.s.isEmpty &&
        !sameExpansion(candidate,other) && overlaps(candidate,rows[other.i]))) continue;
    if (approved.some(other => overlaps(candidate,other))) continue;
    approved.push(candidate);
  }
  return candidates.flatMap(candidate => {
    if (!candidate.expanded) {
      if (candidate.s.isEmpty && approved.some(other =>
          other.start <= candidate.start && candidate.start <= other.start + other.text.length)) return [];
      return [candidate];
    }
    const chosen = approved.find(other => sameExpansion(candidate,other));
    if (chosen) return chosen === candidate ? [candidate] : [];
    const original = rows[candidate.i];
    return [{...original, value:original.text}];
  });
}

function previewChanges(rows) {
  let sample = '', count = 0;
  for (const {text, value} of rows) {
    if (value === text) continue;
    const original = text.split(/\r?\n/);
    for (const [index,line] of value.split(/\r?\n/).entries()) {
      if (original[index] === line) continue;
      if (!count) sample = line.trim() || (line ? '（空白のみ）' : '（空文字）');
      count++;
    }
  }
  return {sample, count};
}

function conversionOptions(command, doc, rows) {
  const user = process.env.USERPROFILE;
  const home = vscode.workspace.getConfiguration('pathswitch').get('gitBashHome') || user;
  const options = [];
  for (const c of commands.slice(1)) {
    if (command !== commands[0].command && command !== c.command) continue;
    const mode = c.command.split('.')[1];
    const optionRows = mode === 'unquote' ? unquoteRows(doc,rows) :
      rows.map(r => ({...r, value:convert(r.text,mode,user,home)}));
    const {sample, count} = previewChanges(optionRows);
    if (count) {
      // Quick Pick focuses prefix matches first, so keep the access key at the start of the label.
      options.push({label:`${pickKeys[mode]} · ${c.title}`, description:count+'件', detail:sample, mode, rows:optionRows});
    }
  }
  return options;
}

function selectionsAfterEdit(doc, choice) {
  let delta = 0;
  const selections = [];
  for (const r of [...choice.rows].sort((a,b) => a.start-b.start)) {
    const value = r.value;
    const ranges = choice.mode === 'unquote' && value !== r.text ?
      unquotedRanges(r.text,value) : [{start:0, end:value.length}];
    selections[r.i] = ranges.map(({start, end}) => {
      const a = doc.positionAt(r.start + delta + start), b = doc.positionAt(r.start + delta + end);
      return r.s.isReversed ? new vscode.Selection(b,a) : new vscode.Selection(a,b);
    });
    delta += value.length - r.text.length;
  }
  return selections.flat();
}

async function run(command) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  if (editor.selections.every(s => s.isEmpty)) {
    if (command === 'pathswitch.unquote') return unquoteAtCursors(editor);
    return;
  }
  const doc = editor.document, version = doc.version;
  const rows = editor.selections.map((s,i) => ({
    s, i, start: doc.offsetAt(s.start), text: doc.getText(s)
  }));
  const options = conversionOptions(command,doc,rows);
  if (!options.length) return vscode.window.setStatusBarMessage('変換できるパスがないか、すでに指定形式です。',3000);
  const choice = command === commands[0].command ?
    await vscode.window.showQuickPick(options,{placeHolder:'英字キーまたは候補名を入力（Enterで確定）'}) : options[0];
  if (!choice || editor !== vscode.window.activeTextEditor || doc.version !== version ||
      rows.length !== editor.selections.length || rows.some(r => !r.s.isEqual(editor.selections[r.i]))) return;
  const ok = await editor.edit(edit => {
    for (const r of choice.rows) {
      if (r.value === r.text) continue;
      if (r.expanded) {
        edit.delete(new vscode.Range(r.range.start,doc.positionAt(r.start+1)));
        edit.delete(new vscode.Range(doc.positionAt(r.start+r.text.length-1),r.range.end));
      } else edit.replace(r.s,r.value);
    }
  },{undoStopBefore:true,undoStopAfter:true});
  if (!ok) return vscode.window.showWarningMessage('選択範囲を編集できませんでした。');
  if (doc.version !== version + 1 || editor !== vscode.window.activeTextEditor) return;
  editor.selections = selectionsAfterEdit(doc,choice);
}
exports.activate = context => {
  for (const {command} of commands) context.subscriptions.push(
    vscode.commands.registerCommand(command, () => run(command)));
};
