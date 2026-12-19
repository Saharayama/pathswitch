const { test } = require('node:test');
const assert = require('node:assert/strict');
const convert = require('../pathConverter');
const user = 'C:\\Users\\user';

for (const [mode,input,expected] of [
 ["windows","$env:USERPROFILE\\Desktop","C:\\Users\\user\\Desktop"],
 ["bash","$env:USERPROFILE\\Desktop","/c/Users/user/Desktop"],
 ["wsl","$env:USERPROFILE\\Desktop","/mnt/c/Users/user/Desktop"],
 ["profile","$env:USERPROFILE\\Desktop","%userprofile%\\Desktop"],
 ["home","$env:USERPROFILE\\Desktop","$HOME/Desktop"],
 ["tilde","$env:USERPROFILE\\Desktop","~/Desktop"],
 ["windows","$ENV:userprofile","C:\\Users\\user"],
 ["windows"," \"$env:USERPROFILE/My Documents\" "," \"C:\\Users\\user\\My Documents\" "],
 ["windows","$env:USERPROFILE2/a","$env:USERPROFILE2/a"],
]) {
  test(`PowerShellの変数を処理する（${mode}） ${input}`, () => {
    assert.equal(convert(input,mode,user),expected);
  });
}

test("チルダの展開は設定したホームを優先する", () => {
  assert.equal(convert('~/a','windows',user,'D:\\home'),'D:\\home\\a');
});

test("プロファイル未設定でも別ユーザーを短縮する", () => {
  assert.equal(convert('C:\\Users\\other\\Desktop','tilde'),'~/Desktop');
});

test("別ドライブのホーム設定でも別ユーザーを短縮する", () => {
  assert.equal(convert('C:\\Users\\other\\Desktop','tilde',user,'D:\\home'),'~/Desktop');
});

test("設定したホームをチルダに短縮する", () => {
  assert.equal(convert('D:\\home\\Desktop','tilde',user,'D:\\home'),'~/Desktop');
});

test("ユーザー配下のホーム設定を優先する", () => {
  assert.equal(convert('C:\\Users\\other\\home\\Desktop','tilde',user,'C:\\Users\\other\\home'),'~/Desktop');
});

test("ホーム設定がPublicでも短縮しない", () => {
  assert.equal(convert('C:\\Users\\Public\\Documents','tilde',user,'C:\\Users\\Public'),'C:\\Users\\Public\\Documents');
});

test("設定したホームを$HOMEに短縮する", () => {
  assert.equal(convert('D:\\home\\Desktop','home',user,'D:\\home'),'$HOME/Desktop');
});

test("設定したホームの外は$HOMEに短縮しない", () => {
  assert.equal(convert('C:\\Users\\user\\Desktop','home',user,'D:\\home'),'C:\\Users\\user\\Desktop');
});

test("未設定のUSERPROFILEは展開しない", () => {
  assert.equal(convert('$env:USERPROFILE/a','windows'),'$env:USERPROFILE/a');
});

test("USERPROFILEはGit Bashの設定に依存しない", () => {
  assert.equal(convert('$env:USERPROFILE/a','windows',user,'D:/home'),user+'\\a');
});

const paths = {APPDATA:user+'\\AppData\\Roaming\\',LOCALAPPDATA:'D:\\Local',PROGRAMDATA:'D:\\Data',
  TEMP:'D:\\Temp',TMP:'E:\\Tmp',PROGRAMFILES:'C:\\Program Files',SYSTEMROOT:'C:\\Windows',
  WINDIR:'C:\\Windows',PUBLIC:'C:\\Users\\Public',ONEDRIVE:'D:\\OneDrive'};

const expectedPaths = [
  // 変数名、Windows、Git Bash、WSL
  ['APPDATA', 'C:\\Users\\user\\AppData\\Roaming', '/c/Users/user/AppData/Roaming', '/mnt/c/Users/user/AppData/Roaming'],
  ['LOCALAPPDATA', 'D:\\Local', '/d/Local', '/mnt/d/Local'],
  ['PROGRAMDATA', 'D:\\Data', '/d/Data', '/mnt/d/Data'],
  ['TEMP', 'D:\\Temp', '/d/Temp', '/mnt/d/Temp'],
  ['TMP', 'E:\\Tmp', '/e/Tmp', '/mnt/e/Tmp'],
  ['PROGRAMFILES', 'C:\\Program Files', '/c/Program Files', '/mnt/c/Program Files'],
  ['SYSTEMROOT', 'C:\\Windows', '/c/Windows', '/mnt/c/Windows'],
  ['WINDIR', 'C:\\Windows', '/c/Windows', '/mnt/c/Windows'],
  ['PUBLIC', 'C:\\Users\\Public', '/c/Users/Public', '/mnt/c/Users/Public'],
  ['ONEDRIVE', 'D:\\OneDrive', '/d/OneDrive', '/mnt/d/OneDrive'],
  ['HOME', 'D:\\Git', '/d/Git', '/mnt/d/Git'],
  ['USERPROFILE', 'C:\\Users\\user', '/c/Users/user', '/mnt/c/Users/user']
];

for (const [name,directory,bash,wsl] of expectedPaths) {
  for (const variable of ['$'+name,'${'+name+'}','%'+name+'%','$env:'+name.toLowerCase()]) {
    test(`${variable}変数単体を展開する`, () => {
      assert.equal(convert(variable,'windows',user,'D:/Git',paths),directory);
    });
    test(`${variable}デスクトップをWindows形式にする`, () => {
      assert.equal(convert(variable+'/Desktop','windows',user,'D:/Git',paths),directory+'\\Desktop');
    });
    test(`${variable}日本語のパスをGit Bash形式にする`, () => {
      assert.equal(convert(variable+'\\資料','bash',user,'D:/Git',paths),bash+'/資料');
    });
    test(`${variable}空白と引用符を維持してWSL形式にする`, () => {
      assert.equal(convert(' "' + variable + '/a b" ','wsl',user,'D:/Git',paths),' "'+wsl+'/a b" ');
    });
    test(`${variable}未設定なら入力を維持する`, () => {
      assert.equal(convert(variable+'/file','windows',undefined,undefined,{}),variable+'/file');
    });
  }
}
for (const input of ['$APPDATA2/a','${APPDATA/a','%APPDATA/a','$env:PATH/a','$SECRET/a']) {
  test(`対象外の変数を維持する ${input}`, () => {
    assert.equal(convert(input,'windows',user,user,{...paths,PATH:user,SECRET:user}),input);
  });
}

test("APPDATAをチルダに短縮する", () => {
  assert.equal(convert('$APPDATA/a','tilde',user,user,paths),'~/AppData/Roaming/a');
});

test("APPDATAをプロファイルに短縮する", () => {
  assert.equal(convert('%APPDATA%/a','profile',user,user,paths),'%userprofile%\\AppData\\Roaming\\a');
});

test("相対パスの環境変数を無視する", () => {
  assert.equal(convert('$TEMP/a','windows',user,user,{TEMP:'relative'}),'$TEMP/a');
});
