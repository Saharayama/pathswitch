# PathSwitch

Windows版VS Codeで選択したパスをWindows・Git Bash・WSLの形式に変換できます。

| 形式 | パス |
| --- | --- |
| Windows | `C:\work\src\main.c` |
| Git Bash | `/c/work/src/main.c` |
| WSL | `/mnt/c/work/src/main.c` |

## 使い方

パスを選択して`Ctrl+Alt+Shift+P`を押し、変換先を選びます。複数行をまとめて変換することもできます。

引用符を外すには、引用符の内側にカーソルを置いて`Ctrl+Alt+Shift+Backspace`を押します。
