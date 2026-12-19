const { test } = require('node:test');
const assert = require('node:assert/strict');
const convert = require('../pathConverter');
const user = 'C:\\Users\\user';

const formats = {windows:user+'\\資料 1\\',bash:'/c/Users/user/資料 1/',wsl:'/mnt/c/Users/user/資料 1/',profile:'%userprofile%\\資料 1\\',home:'$HOME/資料 1/',tilde:'~/資料 1/'};

for (const input of [...Object.values(formats),'C:/Users/user/資料 1/']) {
  for (const [mode,expected] of Object.entries(formats)) {
    test(`形式変換（${mode}） 空白と末尾区切りを維持する ${input}`, () => {
      assert.equal(convert(input,mode,user),expected);
    });
  }
}

const cases = [
 ['windows','\\a\\logs','\\a\\logs'],
 ['bash','\\mnt\\d\\src','\\mnt\\d\\src'],
 ['wsl','C:/one;D:/two','C:/one;D:/two'],
 ['wsl','C:/one;"D:/two"','C:/one;"D:/two"'],
 ['wsl','C:/one;%USERPROFILE%/two','C:/one;%USERPROFILE%/two'],
 ['wsl','C:/one;/mnt/d/two','C:/one;/mnt/d/two'],
 ['wsl','C:/one;two/src','/mnt/c/one;two/src'],
 ['wsl','C:/one;/mnt/data/src','/mnt/c/one;/mnt/data/src'],
 ['profile',user+'2',user+'2'],['tilde',user.toUpperCase(),'~'],
 ['tilde','C:\\Users\\alice\\Desktop','~/Desktop'],
 ['tilde','C:\\Users\\WDAGUtilityAccount\\Desktop','~/Desktop'],
 ['tilde','C:\\Users\\other','~'],
 ['tilde','C:\\Users\\other\\','~/'],
 ['tilde','c:\\uSeRs\\USER2\\資料 1\\','~/資料 1/'],
 ['tilde','C:\\Users\\山田 太郎\\Desktop','~/Desktop'],
 ['tilde','  "C:\\Users\\Other Name\\My Documents"\t','  "~/My Documents"\t'],
 ['tilde',"'C:\\Users\\other\\Desktop'","'~/Desktop'"],
 ["tilde","C:\\Users\\desktop.ini","C:\\Users\\desktop.ini"],
 ["tilde","C:\\Users\\other --force","C:\\Users\\other --force"],
 ["tilde","C:\\Users\\other\\Desktop -v","C:\\Users\\other\\Desktop -v"],
 ["tilde","C:\\Users\\other\\..\\Public\\Documents","C:\\Users\\other\\..\\Public\\Documents"],
 ["tilde","C:\\Users\\other\\..\\shared","C:\\Users\\other\\..\\shared"],
 ["tilde","C:\\Users\\user\\a\\..\\..\\b","C:\\Users\\user\\a\\..\\..\\b"],
 ["tilde","/mnt/c/Users/other/../Public","/mnt/c/Users/other/../Public"],
 ["tilde","/c/Users/DESKTOP.INI","/c/Users/DESKTOP.INI"],
 ["tilde","C:/Users/other/a/../b","~/a/../b"],
 ["tilde","\"C:/Users/Other - Name/a\"","\"~/a\""],
 ["unescape","\\\\server\\share\\folder","\\\\server\\share\\folder"],
 ["unescape","\\\\\\\\server\\\\share\\\\folder","\\\\server\\share\\folder"],
 ["unescape","\"\\\\server\\share\\folder\"","\"\\\\server\\share\\folder\""],
 ["unescape","\"\\\\\\\\server\\\\share\\\\folder\"","\"\\\\server\\share\\folder\""],
 ["unescape","\\\\server\\share\\folder\\\\file","\\\\server\\share\\folder\\\\file"],
 ["unescape","\\\\\\\\server\\\\share\\\\folder\\\\\\\\file","\\\\server\\share\\folder\\\\file"],
 ['tilde','C:/Users/other/Desktop','~/Desktop'],
 ['tilde','/c/Users/other/Desktop','~/Desktop'],
 ['tilde','/mnt/c/Users/other/Desktop','~/Desktop'],
 ['tilde','C:\\Users\\Public\\Documents','C:\\Users\\Public\\Documents'],
 ['tilde','C:\\Users\\Default','C:\\Users\\Default'],
 ['tilde','c:\\USERS\\dEfAuLt UsEr\\Desktop','c:\\USERS\\dEfAuLt UsEr\\Desktop'],
 ['tilde','C:\\Users\\All Users\\Documents','C:\\Users\\All Users\\Documents'],
 ['tilde','C:\\Users\\Public.\\Documents','C:\\Users\\Public.\\Documents'],
 ['tilde','C:\\Users\\Default \\Documents','C:\\Users\\Default \\Documents'],
 ['tilde','C:\\Users\\Publicity\\Desktop','~/Desktop'],
 ['tilde','C:\\Users\\Default2','~'],
 ['tilde','C:\\Users','C:\\Users'],
 ['tilde','C:\\Users\\','C:\\Users\\'],
 ['tilde','C:\\Users\\..\\Windows','C:\\Users\\..\\Windows'],
 ['tilde','C:\\Users\\.\\other','C:\\Users\\.\\other'],
 ['tilde','C:\\Users\\"Other Name"\\Desktop','C:\\Users\\"Other Name"\\Desktop'],
 ['tilde','C:\\Users2\\other','C:\\Users2\\other'],
 ['tilde','D:\\Users\\other\\Desktop','D:\\Users\\other\\Desktop'],
 ['tilde','C:\\Windows\\Users\\other','C:\\Windows\\Users\\other'],
 ['tilde','\\\\server\\Users\\other','\\\\server\\Users\\other'],
 ['tilde','C:\\Users\\other\\x\r\nC:\\Users\\Public\\x\r\nC:\\Users\\other2\\y','~/x\r\nC:\\Users\\Public\\x\r\n~/y'],
 ['profile','C:\\Users\\other\\Desktop','C:\\Users\\other\\Desktop'],
 ['home','C:\\Users\\other\\Desktop','C:\\Users\\other\\Desktop'],
 ['bash','  "D:\\A B"\r\n\r\nE:\\..\t','  "/d/A B"\r\n\r\n/e/..\t'],
 ['backslash','https://example.com','https://example.com'],
 ['backslash','"https://example.com"','"https://example.com"'],
 ['slash','"https://example.com"','"https://example.com"'],
 ['unquote','"https://example.com"','https://example.com'],
 ['unquote',"'ftp://example.com/a'",'ftp://example.com/a'],
 ['unquote','`https://example.com`','https://example.com'],
 ['unquote','"\\\\?\\C:\\path"','"\\\\?\\C:\\path"'],
 ['slash','\\\\server\\share','//server/share'],['windows','/mnt/d','D:\\'],
 ['escape','a\\b','a\\\\b'],['unescape','a\\\\b','a\\b'],
 ['unquote',"'abc'",'abc'],
 ['unquote','""',''],['unquote',"''",''],['unquote','``',''],
 ['slash','""','""'],['unquote','  ""\t','  \t'],
 ['unquote','  `C:\\path`\t','  C:\\path\t'],
 ['unquote','``abc``','`abc`'],
 ['bash','`C:\\path`','`C:\\path`'],
 ['wsl','\\\\server\\a','\\\\server\\a'],['bash','/home/user','/home/user']
];

for (const [mode,input,expected] of cases) {
  const result = input === expected ? '入力を維持する' : JSON.stringify(expected) + ' に変換する';
  test(`パス変換（${mode}） ${JSON.stringify(input)} を ${result}`, () => {
    assert.equal(convert(input,mode,user),expected);
  });
}
