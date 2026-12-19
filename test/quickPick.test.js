const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createEditor, withSelections } = require('../test-support/mockVscode');

const user = 'C:\\Users\\user';
const env = {USERPROFILE:user, APPDATA:user+'\\AppData\\Roaming\\'};

const { contributes } = require('../package.json');

async function pick(mock, choose) {
  let displayed = false;
  mock.window.showQuickPick = items => {
    displayed = true;
    assert.ok(items.length > 0, '候補が空です');
    return choose(items);
  };
  await mock.commands['pathswitch.pick']();
  assert.ok(displayed, 'クイックピックが表示されませんでした');
}

test('マニフェストで宣言したコマンドをすべて登録する', () => {
  const {commands} = createEditor('');
  const declared = contributes.commands.map(item => item.command);
  assert.deepEqual(Object.keys(commands).sort(),declared.sort());
});

test('引用符解除のキー割り当てを登録する', () => {
  const binding = contributes.keybindings.find(item => item.command === 'pathswitch.unquote');
  assert.deepEqual(binding,{
    command:'pathswitch.unquote',key:'ctrl+shift+alt+backspace',when:'editorTextFocus && !editorReadonly'
  });
});

test('複数選択をWSLに変換し選択順と方向を保つ', async () => {
  const mock = createEditor('C:\\a + D:\\bb', {...env});
  mock.editor.selections = [mock.selection(12,7),mock.selection(0,4)];

  await pick(mock, items => items.find(item => item.mode === 'wsl'));

  assert.equal(mock.text,'/mnt/c/a + /mnt/d/bb');
  assert.deepEqual(mock.editor.selections.map(mock.editor.document.getText),['/mnt/d/bb','/mnt/c/a']);
  assert.deepEqual(mock.editor.selections.map(s => s.isReversed),[true,false]);
});

test('複数選択の変換をキャンセルすると文書と選択範囲を維持する', async () => {
  const mock = createEditor('/mnt/c/a + /mnt/d/bb', {...env});
  mock.editor.selections = [mock.selection(20,11),mock.selection(0,8)];
  const version = mock.editor.document.version;

  await pick(mock, () => undefined);

  assert.equal(mock.editor.document.version,version);
  assert.equal(mock.text,'/mnt/c/a + /mnt/d/bb');
  assert.deepEqual(mock.selectedOffsets(),[[11,20],[0,8]]);
});

test('複数のWSLパスをWindows形式へ戻す', async () => {
  const mock = createEditor('/mnt/c/a + /mnt/d/bb', {...env});
  mock.editor.selections = [mock.selection(20,11),mock.selection(0,8)];

  await mock.commands['pathswitch.windows']();

  assert.equal(mock.text,'C:\\a + D:\\bb');
});

test('複数選択をWSLに変換しキャンセル後にWindows形式へ戻す', async () => {
  const mock = createEditor('C:\\a + D:\\bb', {...env});
  const { editor, selection, commands } = mock;
  editor.selections = [selection(12,7),selection(0,4)];
  await pick(mock, items => {
    const wsl = items.find(item => item.mode === 'wsl');
    assert.deepEqual(wsl.label.startsWith('L · '),true);
    assert.deepEqual(wsl.description,'2件');
    assert.deepEqual(wsl.detail,'/mnt/d/bb');
    return wsl;
  });

  assert.deepEqual(mock.text,'/mnt/c/a + /mnt/d/bb');
  assert.deepEqual(editor.selections.map(editor.document.getText),['/mnt/d/bb','/mnt/c/a']);
  assert.deepEqual(editor.selections[0].isReversed,true);
  const version = editor.document.version;
  await pick(mock, () => undefined);

  assert.equal(editor.document.version,version);
  assert.equal(mock.text,'/mnt/c/a + /mnt/d/bb');

  await commands['pathswitch.windows']();

  assert.deepEqual(mock.text,'C:\\a + D:\\bb');
});

test('Wキーの候補を一意に特定できる', async () => {
  const mock = createEditor('/d/work', {...env});
  const { editor, selection } = mock;
  editor.selections = [selection(0,mock.text.length)];
  await pick(mock, items => {
    const [windows, ...otherPrefixMatches] = items.filter(item => item.label.startsWith('W · '));
    assert.deepEqual(otherPrefixMatches,[]);
    assert.deepEqual(windows.mode,'windows');
    assert.deepEqual(windows.detail,'D:\\work');
    assert.deepEqual(mock.text,'/d/work');
    return windows;
  });

  assert.deepEqual(mock.text,'D:\\work');
});

test('APPDATAの展開結果をプレビューして選択する', async () => {
  const mock = createEditor('${APPDATA}/Code', {...env});
  const { editor, selection } = mock;
  editor.selections = [selection(0,mock.text.length)];
  await pick(mock, items => {
    const windows = items.find(item => item.mode === 'windows');
    assert.deepEqual(windows.detail,env.APPDATA+'Code');
    return windows;
  });

  assert.deepEqual(mock.text,env.APPDATA+'Code');
  assert.deepEqual(editor.selections.map(editor.document.getText),[mock.text]);
});

test('PowerShellのプロファイルを展開する', async () => {
  const mock = createEditor('$env:USERPROFILE\\Desktop', {...env});
  const { editor, selection } = mock;
  editor.selections = [selection(0,mock.text.length)];
  await pick(mock, items => {
    const windows = items.find(item => item.mode === 'windows');
    assert.deepEqual(windows.detail,user+'\\Desktop');
    return windows;
  });

  assert.deepEqual(mock.text,user+'\\Desktop');
  assert.deepEqual(editor.selections.map(editor.document.getText),[mock.text]);
});

test('通常のUNCパスではエスケープ解除を提示しない', async () => {
  const mock = createEditor('\\\\server\\share\\file', {...env});
  const { editor, selection } = mock;
  editor.selections = [selection(0,mock.text.length)];
  await pick(mock, items => {
    assert.deepEqual(items.some(item => item.mode === 'unescape'),false);
  });
});

test('チルダに短縮できる行だけを数え逆方向の選択を保つ', async () => {
  const mock = createEditor('C:\\Users\\other\\Desktop\r\nC:\\Users\\Public\\Documents', {...env});
  const { editor, selection } = mock;
  editor.selections = [selection(mock.text.length,0)];
  await pick(mock, items => {
    const tilde = items.find(item => item.mode === 'tilde');
    assert.deepEqual(tilde.label,'T · チルダに短縮');
    assert.deepEqual(tilde.detail,'~/Desktop');
    assert.deepEqual(tilde.description,'1件');
    assert.deepEqual(items.some(item => ['profile','home'].includes(item.mode)),false);
    return tilde;
  });

  assert.deepEqual(mock.text,'~/Desktop\r\nC:\\Users\\Public\\Documents');
  assert.deepEqual(editor.selections.map(editor.document.getText),[mock.text]);
  assert.deepEqual(editor.selections[0].isReversed,true);
});

test('別ユーザーの複数選択をチルダに短縮する', async () => {
  const mock = createEditor('C:\\Users\\other\\a + C:\\Users\\another\\b', {...env});
  const { editor, selection, commands } = mock;
  editor.selections = [selection(0,mock.text.indexOf(' + ')),selection(mock.text.indexOf(' + ')+3,mock.text.length)];

  await commands['pathswitch.tilde']();

  assert.deepEqual(mock.text,'~/a + ~/b');
  assert.deepEqual(editor.selections.map(editor.document.getText),['~/a','~/b']);
});

test('連結する文字列をプレビューする', async () => {
  const mock = createEditor('"abc"de"fgh"', {...env});
  const { editor, selection, selectedOffsets } = mock;
  editor.selections = [selection(5,7)];
  await pick(mock, items => {
    const unquote = items.find(item => item.mode === 'unquote');
    assert.deepEqual(unquote.detail,'de');
    assert.deepEqual(unquote.description,'1件');
    assert.deepEqual(mock.text,'"abc"de"fgh"');
    return unquote;
  });

  assert.deepEqual(mock.text,'"abcdefgh"');
  assert.deepEqual(selectedOffsets(),[[4,6]]);
});

test('競合時は通常の引用符の解除を優先する', async () => {
  const mock = createEditor('"abc"def"ghi"', {...env});
  const { editor, selection, selectedOffsets } = mock;
  editor.selections = [selection(3,8)];
  await pick(mock, items => {
    const unquote = items.find(item => item.mode === 'unquote');
    assert.deepEqual(unquote.detail,'abc');
    assert.deepEqual(unquote.description,'1件');
    return unquote;
  });

  assert.deepEqual(mock.text,'abcdef"ghi"');
  assert.deepEqual(selectedOffsets(),[[0,3]]);
});

test('URLでは引用符を外す候補だけを表示する', async () => {
  const mock = createEditor('"https://example.com"', {...env});
  const { editor, selection, selectedOffsets } = mock;
  editor.selections = [selection(0,mock.text.length)];
  await pick(mock, items => {
    assert.deepEqual(items.map(item => item.mode),['unquote']);
    assert.deepEqual(items[0].label,'Q · 引用符を外す');
    assert.deepEqual(items[0].detail,'https://example.com');
    assert.deepEqual(items[0].description,'1件');
    return items[0];
  });

  assert.deepEqual(mock.text,'https://example.com');
  assert.deepEqual(selectedOffsets(),[[0,mock.text.length]]);
});

test('独立した組をまとめて選択すると引用符の解除を提示しない', async () => {
  const mock = createEditor('"C:\\a" "D:\\b"', {...env});
  const { editor, selection, selectedOffsets } = mock;
  editor.selections = [selection(0,mock.text.length)];
  await pick(mock, items => {
    assert.deepEqual(items.some(item => item.mode === 'unquote'),false);
    return undefined;
  });

  assert.deepEqual(mock.text,'"C:\\a" "D:\\b"');
  assert.deepEqual(selectedOffsets(),[[0,mock.text.length]]);
});

test('キャンセルしても選択範囲を保つ', async () => {
  const mock = createEditor('"C:\\path"', {...env});
  const { editor, selection, selectedOffsets } = mock;
  editor.selections = [selection(4,8)];
  const version = editor.document.version;
  await pick(mock, items => {
    const unquote = items.find(item => item.mode === 'unquote');
    assert.deepEqual(unquote.detail,'C:\\path');
    return undefined;
  });

  assert.equal(editor.document.version,version);
  assert.equal(mock.text,'"C:\\path"');
  assert.deepEqual(selectedOffsets(),[[4,8]]);
});

test('選択範囲とカーソルが混在すると選択範囲を優先する', async () => {
  const mock = createEditor('"a" "b"', {...env});
  const { editor, selection, commands } = mock;
  editor.selections = [selection(0,3),selection(6)];

  await commands['pathswitch.unquote']();

  assert.deepEqual(mock.text,'a "b"');
  assert.deepEqual(editor.selections.map(editor.document.getText),['a','']);
});

test('逆方向のバッククォート選択を解除する', async () => {
  const mock = createEditor('cd `C:\\work`', {...env});
  const { editor, selection, commands } = mock;
  editor.selections = [selection(mock.text.length,3)];

  await commands['pathswitch.unquote']();

  assert.deepEqual(mock.text,'cd C:\\work');
  assert.deepEqual(editor.selections.map(editor.document.getText),['C:\\work']);
});

test('複数行の変換後に逆方向の選択を復元する', async () => {
  const mock = createEditor('  " a "  \r\nplain\r\n\t`b` ', {...env});
  const { editor, selection, selectedOffsets } = mock;
  editor.selections = [selection(mock.text.length,0)];
  await pick(mock, items => {
    const unquote = items.find(item => item.mode === 'unquote');
    assert.deepEqual(unquote.label,'Q · 引用符を外す');
    return unquote;
  });
  const picked = withSelections('  « a »  \r\nplain\r\n\t«b» ');
  assert.deepEqual(mock.text,picked.text);
  assert.deepEqual(selectedOffsets(),picked.ranges);
  assert.deepEqual(editor.selections.map(s => s.isReversed),[true,true]);
});

test('空の引用符は削除位置にカーソルを置く', async () => {
  const mock = createEditor('""\r\n"abc"', {...env});
  const { editor, selection, selectedOffsets } = mock;
  editor.selections = [selection(0,mock.text.length)];
  await pick(mock, items => {
    const unquote = items.find(item => item.mode === 'unquote');
    assert.deepEqual(unquote.detail,'（空文字）');
    assert.deepEqual(unquote.description,'2件');
    return unquote;
  });

  assert.deepEqual(mock.text,'\r\nabc');
  assert.deepEqual(selectedOffsets(),[[0,0],[2,5]]);
});

test('選択なしではパスを変換しない', async () => {
  const mock = createEditor('"C:\\a"', {...env});
  const { editor, selection, commands } = mock;
  editor.selections = [selection(3)];

  await commands['pathswitch.pick']();

  await commands['pathswitch.windows']();

  assert.deepEqual(mock.text,'"C:\\a"');
});

test('引用符が見つからない場合は通知する', async () => {
  const mock = createEditor('plain', {...env});
  const { editor, selection, commands } = mock;
  editor.selections = [selection(3)];

  await commands['pathswitch.unquote']();

  assert.deepEqual(mock.state.status,'取り除ける引用符の組が見つかりません。');
});
