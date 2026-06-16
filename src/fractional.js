const BASE = 62;
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function toChar(n) {
  return CHARS[n];
}

function fromChar(c) {
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'A' && c <= 'Z') return c.charCodeAt(0) - 55;
  if (c >= 'a' && c <= 'z') return c.charCodeAt(0) - 61;
  return 0;
}

function midpoint(a, b) {
  if (a == null) a = '';
  if (b == null) b = '';

  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) {
    i++;
  }

  const aRest = a.slice(i);
  const bRest = b.slice(i);

  const aDigits = stringToDigits(aRest);
  const bDigits = stringToDigits(bRest);

  const mid = midpointDigits(aDigits, bDigits);
  return a.slice(0, i) + digitsToString(mid);
}

function stringToDigits(s) {
  const digits = [];
  for (let i = 0; i < s.length; i++) {
    digits.push(fromChar(s[i]));
  }
  return digits;
}

function digitsToString(digits) {
  let s = '';
  for (const d of digits) {
    s += toChar(d);
  }
  return s;
}

function midpointDigits(a, b) {
  let carry = 0;
  const result = [];

  const maxLen = Math.max(a.length, b.length) + 1;

  for (let i = 0; i < maxLen; i++) {
    const aVal = i < a.length ? a[i] : 0;
    const bVal = i < b.length ? b[i] : BASE;
    const sum = aVal + bVal + carry;

    if (sum % 2 === 0 && sum > 0) {
      result.push(sum / 2);
      carry = 0;
      break;
    } else if (sum % 2 === 0 && sum === 0) {
      result.push(0);
      carry = 0;
    } else {
      result.push(Math.floor(sum / 2));
      carry = BASE;
    }
  }

  if (carry > 0) {
    result.push(Math.floor(carry / 2));
  }

  while (result.length > 0 && result[result.length - 1] === 0) {
    result.pop();
  }

  return result;
}

function generateKeyBefore(before) {
  return midpoint(null, before);
}

function generateKeyAfter(after) {
  return midpoint(after, null);
}

function generateKeyBetween(after, before) {
  if (after != null && before != null && after >= before) {
    throw new Error('after must be less than before');
  }
  return midpoint(after, before);
}

module.exports = {
  midpoint,
  generateKeyBefore,
  generateKeyAfter,
  generateKeyBetween,
};
