// A small glob matcher for project-relative paths, with no dependency. Paths are strings only:
// nothing here touches the filesystem.
//   **/  zero or more folders (so `**/*.sql` also matches a root-level `x.sql`)
//   /**  everything beneath a folder (`.github/workflows/**`)
//   **   anywhere else: any characters, `/` and newlines included (a path from `git -z` can hold one)
//   *    any characters except `/`
//   ?    one character except `/`
// Everything else is literal. Matching is case-insensitive and anchored at both ends.

const REGEXP_SPECIAL = '.+^${}()|[]\\/';

export function normalizePath(path) {
  return String(path).replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
}

export function globToRegExp(pattern) {
  const glob = normalizePath(pattern);
  let source = '';
  let index = 0;
  while (index < glob.length) {
    const char = glob[index];
    if (char === '*') {
      let end = index;
      while (glob[end] === '*') end += 1;
      if (end - index >= 2) {
        const startsSegment = index === 0 || glob[index - 1] === '/';
        if (startsSegment && glob[end] === '/') {
          // `**/` is zero or more whole folders.
          source += '(?:.*/)?';
          index = end + 1;
        } else {
          source += '.*';
          index = end;
        }
      } else {
        source += '[^/]*';
        index = end;
      }
    } else if (char === '?') {
      source += '[^/]';
      index += 1;
    } else {
      source += REGEXP_SPECIAL.includes(char) ? `\\${char}` : char;
      index += 1;
    }
  }
  // `s` so the `.` inside `**` matches a newline. `*` and `?` stay on `[^/]` and do not cross a folder.
  return new RegExp(`^${source}$`, 'is');
}

export function matchGlob(pattern, path) {
  return globToRegExp(pattern).test(normalizePath(path));
}
