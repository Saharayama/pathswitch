'use strict';

const pathNames = 'HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|TEMP|TMP|PROGRAMFILES|SYSTEMROOT|WINDIR|PUBLIC|ONEDRIVE';
const variablePattern = new RegExp(
  `(?:%(${pathNames})%|\\$env:(${pathNames})|\\$\\{(${pathNames})\\}|\\$(${pathNames}))`, 'i');
const pathVariable = new RegExp(`^${variablePattern.source}$`, 'i');
const pathList = new RegExp(String.raw`;[ \t]*["']?(?:[a-z]:[\\/]|%(?:${pathNames})%[\\/]|/mnt/[a-z]/)`, 'i');

const windowsRoot = /(?:[a-z]:[\\/]|[\\/]{2}[^\\/:*?"<>|]+[\\/][^\\/:*?"<>|]+[\\/])/;
const windowsRelativeRoot = new RegExp(`(?:\\.{1,2}|${variablePattern.source})[\\\\/]`, 'i');
const windowsComponents = /(?:[^:*?"<>|'`]|"[^"]*"|'[^']*'|`[^`]*`)*/;
const windowsPath = new RegExp(`^${windowsRoot.source}[^:*?"<>|]*$`,'i');
const windowsPrefix = new RegExp(`(?:^|[ \\t=([{,:;])(?:${windowsRoot.source}|${windowsRelativeRoot.source})${windowsComponents.source}$`,'i');

function isJoinableGap(text, left, right) {
  return !/[\s,;+=&|<>()\[\]{}*?!'"`]/.test(text.slice(left+1,right));
}

function canJoinQuotePair(text, start, end) {
  const quoted = text.slice(start,end+1);
  return convert(quoted, 'unquote') !== quoted;
}

function singleQuoteRunEnd(text, quotes, start) {
  let count = 1, previous = quotes[start], end = -1;
  for (let i = start+1; i < quotes.length; i++) {
    const quote = quotes[i];
    if (quote.mark !== "'") continue;
    if (quote.escaped) break;
    if (count % 2 === 0) {
      if (!isJoinableGap(text,previous.column,quote.column)) break;
    } else if (!canJoinQuotePair(text,previous.column,quote.column)) break;
    count++;
    if (count >= 4 && count % 2 === 0 && !quote.wordApostrophe) end = i;
    previous = quote;
  }
  // A dangling non-word quote makes the inferred apostrophe roles ambiguous.
  return count % 2 !== 0 && !previous.wordApostrophe ? -1 : end;
}

function scanQuotePairs(text) {
  const textWithoutWordApostrophes = text.replace(/(?<=[a-zA-Z0-9_])'(?=[a-zA-Z0-9_])/g, '_');
  const quotes = [];
  for (const {0:mark, index:column} of text.matchAll(/['"`]/g)) {
    let previous = column;
    while (previous > 0 && text[previous-1] === '\\') previous--;
    quotes.push({column, mark, escaped:(column-previous) % 2 === 1,
      wordApostrophe:mark === "'" && textWithoutWordApostrophes[column] !== mark});
  }

  const pairs = [];
  let opening, ambiguous = false, wordQuoteRunEnd = -1;
  for (const [i, quote] of quotes.entries()) {
    if (quote.wordApostrophe && i > wordQuoteRunEnd) continue;
    if (!opening) {
      if (!quote.escaped) opening = quote;
      else if (windowsPrefix.test(textWithoutWordApostrophes.slice(0,quote.column))) {
        // A literal Windows path separator can precede a quoted path component.
        let j = i+1;
        while (j < quotes.length && (quotes[j].mark !== quote.mark ||
            (quotes[j].wordApostrophe && j > wordQuoteRunEnd))) j++;
        const closing = quotes[j];
        if (closing && !closing.escaped && /^(?:[\\/. \t),;\]}]|$)/.test(text.slice(closing.column+1))) {
          opening = quote;
        }
      }
      // A single quote inside a word can delimit a complete run of adjacent quoted strings.
      if (opening && quote.mark === "'" && i > wordQuoteRunEnd) wordQuoteRunEnd = singleQuoteRunEnd(text,quotes,i);
      continue;
    }
    if (quote.mark !== opening.mark) continue;

    const start = opening.column, end = quote.column;
    if (quote.escaped) {
      if (!windowsPath.test(text.slice(start+1,end)) || !/^(?:[ \t),;\]}]|$)/.test(text.slice(end+1))) continue;
      // A later quote that looks like a closing delimiter leaves the trailing backslash ambiguous.
      let j = i+1;
      while (j < quotes.length && (quotes[j].mark !== quote.mark || quotes[j].escaped ||
          (quotes[j].wordApostrophe && j > wordQuoteRunEnd))) j++;
      const next = quotes[j];
      if (next && (next.column === text.length-1 || !/[ \t=([{,:;]/.test(text[next.column-1]))) {
        ambiguous = true;
        continue;
      }
    }

    pairs.push({start, end, ambiguous});
    opening = undefined;
    ambiguous = false;
  }
  return {pairs, dangling:opening?.column, textWithoutWordApostrophes};
}

function hasIndependentQuotePairs(text, start, end) {
  const selected = text.slice(start,end);
  // Repeated delimiters surrounding a single body can still be removed one layer at a time.
  const repeated = /^(['"`])(\1+)((?:(?!\1).)*)\2\1$/.exec(selected.trim());
  if (repeated && isJoinableGap(repeated[3],-1,repeated[3].length)) return false;
  const {pairs} = scanQuotePairs(text);
  if (pairs.filter(pair => start <= pair.start && pair.end < end).length > 1) return true;
  // An explicit selection may itself contain quoted strings inside an outer pair.
  return (start !== 0 || end !== text.length) && scanQuotePairs(selected).pairs.length > 1;
}

function joinQuotePairs(text, textWithoutWordApostrophes, left, right) {
  if (left && right && !left.ambiguous && !right.ambiguous &&
      text[left.end] === text[right.start] &&
      isJoinableGap(textWithoutWordApostrophes,left.end,right.start) &&
      canJoinQuotePair(text,left.start,left.end) &&
      canJoinQuotePair(text,left.end,right.start) &&
      canJoinQuotePair(text,right.start,right.end)) {
    return {start:left.end, end:right.start, join:true};
  }
}

function findQuotePair(text, cursor) {
  const {pairs, textWithoutWordApostrophes} = scanQuotePairs(text);
  let previousPair, nearest, distance = Infinity;
  for (const group of pairs) {
    const {start, end, ambiguous} = group;
    const pair = ambiguous ? undefined : {start, end};
    if (start < cursor && cursor <= end) return pair;
    if (previousPair && previousPair.end < cursor && cursor <= start) {
      const joined = joinQuotePairs(text,textWithoutWordApostrophes,previousPair,group);
      if (joined) return joined;
    }
    const gap = cursor <= start ? text.slice(cursor,start) : text.slice(end+1,cursor);
    if (/^[ \t]*$/.test(gap) && gap.length <= distance) {
      nearest = gap.length < distance ? pair : undefined;
      distance = gap.length;
    }
    if (cursor <= start) break;
    previousPair = group;
  }
  return nearest;
}

function findSelectionQuotePair(text, start, end) {
  const {pairs, dangling, textWithoutWordApostrophes} = scanQuotePairs(text);
  const regular = pairs.filter(pair => !pair.ambiguous).map(({start, end}) => ({start, end}));
  const containsSelection = pair => pair.start <= start && end <= pair.end+1;
  const surrounding = regular.find(containsSelection);
  if (surrounding) return surrounding;

  const joins = [];
  for (let i = 1; i < pairs.length; i++) {
    const joined = joinQuotePairs(text,textWithoutWordApostrophes,pairs[i-1],pairs[i]);
    if (joined) joins.push(joined);
  }
  const surroundingJoin = joins.find(containsSelection);
  if (surroundingJoin) return surroundingJoin;

  // When the selection crosses a boundary, identify a pair from its selected delimiters.
  const inside = column => start <= column && column < end;
  const selected = pairs.flatMap(pair => [pair.start,pair.end]).filter(inside);
  if (dangling !== undefined && inside(dangling)) selected.push(dangling);
  if (selected.length === 1) {
    return regular.find(pair => pair.start === selected[0] || pair.end === selected[0]);
  }
  if (selected.length === 2) {
    return [...regular,...joins].find(pair => pair.start === selected[0] && pair.end === selected[1]);
  }
}

const slash = s => s.replaceAll('\\', '/');
const back = s => s.replaceAll('/', '\\');
const root = s => /^[a-z]:[\\/]/i.test(s || '') ? slash(s).replace(/\/+$/, '') : '';

function resolveDrivePath(input, user, git, env) {
  if (input.startsWith('\\') || pathList.test(input)) return;
  let path = slash(input);
  if (path.includes('//')) return;
  const variable = path.split('/')[0];
  const match = pathVariable.exec(variable);
  if (match || variable === '~') {
    const name = match ? match.slice(1).find(Boolean).toUpperCase() : 'HOME';
    let base;
    if (name === 'HOME') base = git;
    else if (name === 'USERPROFILE') base = user;
    else base = root(env[name]);
    if (!base) return;
    path = base + path.slice(variable.length);
    if (/^[a-z]:$/i.test(path)) path += '/';
  }
  const unix = /^\/(?:mnt\/)?([a-z])(?=\/|$)/i.exec(path);
  if (unix) path = unix[1] + ':' + (path.slice(unix[0].length) || '/');
  if (!/^[a-z]:\//i.test(path)) return;
  return path;
}

function shortenToTilde(path, homeTail) {
  const profileDirectory = /^c:\/users\/([^/<>:"|?*\x00-\x1f]+)(?=\/|$)/i.exec(path);
  if (profileDirectory) {
    const name = profileDirectory[1].replace(/[ .]+$/,'');
    if (!name || /^(?:public|default|default user|all users|desktop\.ini)$/i.test(name)) return;
  }
  if (homeTail === undefined && !profileDirectory) return;
  const relative = homeTail ?? path.slice(profileDirectory[0].length);
  let depth = 0;
  for (const segment of relative.split('/')) {
    if (!segment || segment === '.') continue;
    depth += segment === '..' ? -1 : 1;
    if (depth < 0) return;
  }
  return '~' + relative;
}

function relativeToHome(path, base) {
  if (!base || path.slice(0,base.length).toLowerCase() !== base.toLowerCase()) return;
  const tail = path.slice(base.length);
  if (!tail || tail.startsWith('/')) return tail;
}

function convert(text, mode, profile, home = profile, env = process.env) {
  const user = root(profile), git = root(home);
  const quotePattern = mode === 'unquote' ? /^(['"`]).*\1$/ : /^(['"]).*\1$/;
  function line(raw) {
    const t = raw.trim();
    if (!t) return raw;
    const q = quotePattern.test(t) ? t[0] : '';
    const s = q ? t.slice(1,-1) : t;
    if ((!s && mode !== 'unquote') || /^[\\/]{2}[?.][\\/]/.test(s)) return raw;
    const put = v => raw.replace(t, () => v);
    const wrap = v => put(q + v + q);
    if (mode === 'unquote') return put(s);
    if (/^[a-z][\w+.-]*:\/\//i.test(s)) return raw;
    if (mode === 'escape') return wrap(s.replaceAll('\\','\\\\'));
    if (mode === 'unescape') {
      if (/^\\\\[^\\]/.test(s)) return raw;
      return wrap(s.replaceAll('\\\\','\\'));
    }
    if (mode === 'slash') return wrap(slash(s));
    if (mode === 'backslash') return wrap(back(s));

    const path = resolveDrivePath(s,user,git,env);
    if (!path) return raw;
    const drive = path[0].toLowerCase();
    const rest = path.slice(2);
    if (mode === 'windows') return wrap(drive.toUpperCase() + ':' + back(rest));
    if (mode === 'bash' || mode === 'wsl')
      return wrap((mode === 'bash' ? '/' : '/mnt/') + drive + rest);
    const tail = relativeToHome(path, mode === 'profile' ? user : git);
    if (mode === 'tilde') {
      if (!q && /\s--?\S/.test(s)) return raw;
      const shortened = shortenToTilde(path,tail);
      return shortened === undefined ? raw : wrap(shortened);
    }
    if (tail === undefined) return raw;
    if (mode === 'profile') return wrap('%userprofile%' + back(tail));
    if (mode === 'home') return wrap('$HOME' + tail);
    return raw;
  }
  return text.replace(/[^\r\n]+/g, line);
}
module.exports = convert;
module.exports.findQuotePair = findQuotePair;
module.exports.findSelectionQuotePair = findSelectionQuotePair;
module.exports.hasIndependentQuotePairs = hasIndependentQuotePairs;
