const { readFileSync } = require('node:fs');
const { compileFunction } = require('node:vm');

// Inject dependencies locally so parallel tests never patch Node's module loader or process.env.
function compileModule(id) {
  const filename = require.resolve(id);
  return compileFunction(readFileSync(filename,'utf8'), ['require','module','exports','process'], {filename});
}

const loadExtension = compileModule('../extension');
const loadConverter = compileModule('../pathConverter');

class Range {
  constructor(start,end){this.start=start;this.end=end;}
}
class Selection extends Range {
  constructor(a,b){
    const reversed = a.line > b.line || (a.line === b.line && a.character > b.character);
    super(reversed ? b : a,reversed ? a : b);
    this.active=b;this.isReversed=reversed;this.isEmpty=a.line===b.line && a.character===b.character;
  }
  isEqual(other){return this===other;}
}

function withSelections(marked) {
  const ranges = [];
  let text = '', start;
  for (const part of marked.split(/([│«»])/)) {
    if (part === '│') ranges.push([text.length,text.length]);
    else if (part === '«') start = text.length;
    else if (part === '»') ranges.push([start,text.length]);
    else text += part;
  }
  return {text,ranges};
}

function createEditor(text, env = {}) {
  const state = {};
  const history = [];
  let startsUndoGroup = true;
  const doc={
    version:1,
    getText:s=>text.slice(doc.offsetAt(s.start),doc.offsetAt(s.end)),
    lineAt:line=>({text:text.split(/\r?\n/)[line]}),
    positionAt(offset){
      const lines = text.slice(0,offset).split('\n');
      return {line:lines.length-1,character:lines.at(-1).replace(/\r$/,'').length};
    },
    offsetAt:({line,character})=>text.split('\n').slice(0,line).reduce((n,s)=>n+s.length+1,character)
  };
  const selection = (a,b=a)=>new Selection(doc.positionAt(a),doc.positionAt(b));
  const editor={document:doc,selections:[],
    edit(fn,options = {}){
      const changes=[];
      const replace=(s,v)=>changes.push({start:doc.offsetAt(s.start),end:doc.offsetAt(s.end),v});
      fn({replace,delete:s=>replace(s,'')});
      if (startsUndoGroup || options.undoStopBefore !== false) history.push(text);
      startsUndoGroup = options.undoStopAfter !== false;
      for (const {start,end,v} of changes.sort((a,b) => b.start-a.start)) {
        text = text.slice(0,start) + v + text.slice(end);
      }
      doc.version++;

      return true;
    }
  };
  const commands={};
  const window = {
    activeTextEditor:editor,
    showQuickPick() { throw new Error('予期しないクイックピック'); },
    setStatusBarMessage(message) { state.status = message; }
  };
  const api = {
    Range, Selection, window,
    commands:{registerCommand(name, handler) { commands[name] = handler; }},
    workspace:{getConfiguration:() => ({get:() => ''})}
  };
  const converter = {exports:{}};
  loadConverter(require,converter,converter.exports,{env});
  const extension = {exports:{}};
  function dependencies(id) {
    if (id === 'vscode') return api;
    if (id === './pathConverter') return converter.exports;
    return require('../' + id);
  }
  loadExtension(dependencies,extension,extension.exports,{env});
  extension.exports.activate({subscriptions:[]});
  const selectedOffsets = () => editor.selections.map(s => [doc.offsetAt(s.start),doc.offsetAt(s.end)]);
  function undo() {
    if (!history.length) return false;
    text = history.pop();
    doc.version++;
    startsUndoGroup = true;
    return true;
  }
  return {editor, undo, window, commands, selection, selectedOffsets, state, get text() { return text; }};
}

module.exports = {createEditor, withSelections};
